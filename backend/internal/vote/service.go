package vote

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/pulsepoll/backend/internal/poll"
	"github.com/pulsepoll/backend/internal/realtime"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
)

var (
	ErrOptionRequired = errors.New("please select an option before voting")
	ErrInvalidOption  = errors.New("selected option does not belong to this poll")
	ErrPollNotOpen    = errors.New("this poll is closed and no longer accepting votes")
	ErrPollDraft      = errors.New("this poll has not been published yet")
	ErrAlreadyVoted   = errors.New("you have already voted in this poll")
)

// Service validates votes, persists them durably in MongoDB, updates Redis atomically,
// and publishes realtime update events over Redis Pub/Sub.
type Service struct {
	votes  *mongo.Collection
	polls  *poll.Service
	cache  *poll.Cache
	voters *VoterIdentity
}

// NewService creates a vote Service.
func NewService(db *mongo.Database, polls *poll.Service, cache *poll.Cache, voters *VoterIdentity) *Service {
	return &Service{
		votes:  db.Collection("votes"),
		polls:  polls,
		cache:  cache,
		voters: voters,
	}
}

// CastVote validates and records a single vote for pollID. altVoterKey is an
// optional second identity for the same browser (the anonymous cookie when
// logged in, or the linked user when anonymous after logout); a prior vote
// under either identity counts as a duplicate.
func (s *Service) CastVote(ctx context.Context, pollID, optionID, userID, voterKey, altVoterKey string) (*poll.PollResponse, error) {
	optionID = strings.TrimSpace(optionID)
	if optionID == "" {
		return nil, ErrOptionRequired
	}

	doc, err := s.polls.GetDocument(ctx, pollID)
	if err != nil {
		return nil, err
	}

	now := time.Now().UTC()
	effStatus := doc.EffectiveStatus(now)
	if effStatus == poll.StatusDraft {
		if userID == "" || doc.OwnerID.Hex() != userID {
			return nil, poll.ErrPollNotFound
		}
		return nil, ErrPollDraft
	}
	if effStatus != poll.StatusOpen {
		return nil, ErrPollNotOpen
	}

	validOption := false
	for _, opt := range doc.Options {
		if opt.ID == optionID {
			validOption = true
			break
		}
	}
	if !validOption {
		return nil, ErrInvalidOption
	}

	// Derive the per-poll storage key once; everything below (Mongo insert,
	// Redis voters/choices) uses it, never the raw identity.
	altDerivedKey := ""
	if s.voters != nil && voterKey != "" {
		if altVoterKey != "" && altVoterKey != voterKey {
			altDerivedKey = s.voters.DeriveKey(pollID, altVoterKey)
		}
		voterKey = s.voters.DeriveKey(pollID, voterKey)
	}

	// Fast-path duplicate check in Redis when cache is warm.
	if found, warm, err := s.cache.HasVoter(ctx, pollID, voterKey); err == nil && warm && found {
		return nil, ErrAlreadyVoted
	}

	// Alternate-identity duplicate check (identity switching): a prior vote
	// under the linked/second identity blocks this vote.
	if altDerivedKey != "" {
		if found, warm, err := s.cache.HasVoter(ctx, pollID, altDerivedKey); err == nil && warm && found {
			return nil, ErrAlreadyVoted
		}
		var existing struct{ ID primitive.ObjectID }
		if err := s.votes.FindOne(ctx, bson.M{"poll_id": doc.ID, "voter_key": altDerivedKey}).Decode(&existing); err == nil {
			return nil, ErrAlreadyVoted
		}
	}

	// Durable write to MongoDB protected by the unique index on (poll_id, voter_key).
	// Writing MongoDB first guarantees a concurrent duplicate race can never double-count
	// and no vote is ever acknowledged before it is durably stored.
	voteDoc := &Vote{
		ID:        primitive.NewObjectID(),
		PollID:    doc.ID,
		OptionID:  optionID,
		VoterKey:  voterKey,
		CreatedAt: now,
	}
	if _, err := s.votes.InsertOne(ctx, voteDoc); err != nil {
		if mongo.IsDuplicateKeyError(err) {
			return nil, ErrAlreadyVoted
		}
		return nil, fmt.Errorf("insert vote: %w", err)
	}

	// Re-validate against a fresh poll read: the poll may have been closed,
	// expired, unpublished, or deleted between the first read and the insert.
	// Roll back our insert rather than acknowledging a vote that should not count.
	freshDoc, ferr := s.polls.GetDocument(ctx, pollID)
	rollback := func() {
		_, _ = s.votes.DeleteOne(ctx, bson.M{"_id": voteDoc.ID})
	}
	if ferr != nil {
		rollback()
		return nil, ferr
	}
	freshStatus := freshDoc.EffectiveStatus(time.Now().UTC())
	if freshStatus == poll.StatusDraft {
		rollback()
		if userID == "" || freshDoc.OwnerID.Hex() != userID {
			return nil, poll.ErrPollNotFound
		}
		return nil, ErrPollDraft
	}
	if freshStatus != poll.StatusOpen {
		rollback()
		return nil, ErrPollNotOpen
	}
	optionStillValid := false
	for _, opt := range freshDoc.Options {
		if opt.ID == optionID {
			optionStillValid = true
			break
		}
	}
	if !optionStillValid {
		rollback()
		return nil, ErrInvalidOption
	}
	doc = freshDoc

	// Bump the durable document version; it is the authoritative monotonic
	// version carried by the response and the live SSE event below.
	if ver, verr := s.polls.BumpPollVersion(ctx, pollID); verr == nil {
		doc.Version = ver
		if aerr := s.polls.ApplyVoteResult(ctx, pollID, optionID, ver); aerr != nil {
			slog.Warn("apply_vote_result_failed", "poll_id", pollID, "err", aerr)
		}
	}

	// Update Redis counts, voters set, and monotonic version atomically via Lua script.
	snap, warm, err := s.cache.ApplyVoteAtomic(ctx, doc, voterKey, optionID)
	if err != nil || !warm {
		if err != nil {
			slog.Warn("redis_apply_vote_failed", "poll_id", pollID, "err", err)
		}
		// Cache was cold or Redis had a transient hiccup; rebuild authoritatively from MongoDB
		// (which already contains this newly committed vote).
		snap, err = s.polls.HydrateAfterVote(ctx, doc)
		if err != nil {
			return nil, err
		}
	}

	// Publish live update to all SSE subscribers via Redis Pub/Sub.
	// NOTE: snap.Version (from the atomic Lua counter) is intentionally used
	// for the event, not doc.Version: Lua assigns versions in apply order, so
	// the highest version always carries the complete total. The durable doc
	// version (bumped above) seeds the Redis counter after cache loss.
	if err := realtime.Publish(ctx, s.cache.Client(), realtime.Event{
		Type:         realtime.EventVoteUpdated,
		PollID:       pollID,
		Status:       effStatus,
		Counts:       snap.Counts,
		TotalVotes:   snap.TotalVotes,
		Version:      snap.Version,
		LastOptionID: optionID,
		ExpiresAt:    doc.ExpiresAt,
		UpdatedAt:    now,
	}); err != nil {
		slog.Warn("publish_vote_updated_failed", "poll_id", pollID, "err", err)
	}

	isOwner := userID != "" && doc.OwnerID.Hex() == userID
	return s.polls.BuildResponse(doc, snap, isOwner, true, optionID), nil
}
