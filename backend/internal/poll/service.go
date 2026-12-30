package poll

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/pulsepoll/backend/internal/realtime"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"golang.org/x/sync/singleflight"
)

var (
	ErrInvalidPollID       = errors.New("invalid poll id")
	ErrPollNotFound        = errors.New("poll not found")
	ErrForbidden           = errors.New("you do not have permission to manage this poll")
	ErrOptionsLockedByVote = errors.New("options cannot be modified after votes have been cast")
	ErrInvalidTransition   = errors.New("invalid poll status transition")
)

// Service orchestrates MongoDB poll persistence, Redis caching, and realtime event publishing.
type Service struct {
	polls        pollRepository
	votes        voteRepository
	results      resultRepository
	cache        *Cache
	publicAppURL string
	hydrateGroup singleflight.Group
	// deriveVoterKey maps a raw voter identity to its per-poll storage key.
	// May be nil in tests, in which case raw keys are used unchanged.
	deriveVoterKey func(pollID, rawKey string) string
}

// NewService creates a poll Service.
func NewService(db *mongo.Database, cache *Cache, publicAppURL string, deriveVoterKey func(pollID, rawKey string) string) *Service {
	return &Service{
		polls:          &mongoPollRepository{col: db.Collection("polls")},
		votes:          &mongoVoteRepository{col: db.Collection("votes")},
		results:        &mongoResultRepository{col: db.Collection("poll_results")},
		cache:          cache,
		publicAppURL:   strings.TrimRight(publicAppURL, "/"),
		deriveVoterKey: deriveVoterKey,
	}
}

func (s *Service) deriveKey(pollID, rawKey string) string {
	if rawKey == "" || s.deriveVoterKey == nil {
		return rawKey
	}
	return s.deriveVoterKey(pollID, rawKey)
}

// BumpPollVersion atomically increments the poll document's durable version
// and returns the new value. This is the authoritative monotonic version
// carried by API responses and SSE events.
func (s *Service) BumpPollVersion(ctx context.Context, pollID string) (int64, error) {
	oid, err := primitive.ObjectIDFromHex(pollID)
	if err != nil {
		return 0, ErrPollNotFound
	}
	return s.polls.incVersion(ctx, oid)
}

// ShareURL returns the canonical public share link for a poll.
func (s *Service) ShareURL(pollID string) string {
	return fmt.Sprintf("%s/polls/%s", s.publicAppURL, pollID)
}

// Create validates and creates a new poll in MongoDB and warms its Redis hash.
func (s *Service) Create(ctx context.Context, ownerIDHex string, req CreatePollRequest) (*PollResponse, error) {
	ownerOID, err := primitive.ObjectIDFromHex(ownerIDHex)
	if err != nil {
		return nil, ErrForbidden
	}

	now := time.Now().UTC()
	validated, fields := ValidateCreate(req, now)
	if fields != nil {
		return nil, &FieldValidationError{Fields: fields}
	}

	doc := &Poll{
		ID:                    primitive.NewObjectID(),
		OwnerID:               ownerOID,
		Question:              validated.Question,
		Description:           validated.Description,
		Options:               validated.Options,
		Status:                validated.Status,
		ShowResultsBeforeVote: validated.ShowResultsBeforeVote,
		ExpiresAt:             validated.ExpiresAt,
		CreatedAt:             now,
		UpdatedAt:             now,
	}

	if err := s.polls.insert(ctx, doc); err != nil {
		return nil, err
	}

	if err := s.cache.InitPoll(ctx, doc); err != nil {
		slog.Warn("init_poll_redis_failed", "poll_id", doc.ID.Hex(), "err", err)
	}
	zeroCounts := make(map[string]int64, len(doc.Options))
	for _, opt := range doc.Options {
		zeroCounts[opt.ID] = 0
	}
	if err := s.results.reset(ctx, doc.ID, zeroCounts, 0); err != nil {
		slog.Warn("init_poll_result_failed", "poll_id", doc.ID.Hex(), "err", err)
	}

	snap := &CountsSnapshot{
		Counts:     make(map[string]int64, len(doc.Options)),
		TotalVotes: 0,
		Version:    0,
	}
	return s.BuildResponse(doc, snap, true, false, ""), nil
}

// GetDocument fetches the raw Poll document from MongoDB by hex ID.
func (s *Service) GetDocument(ctx context.Context, pollID string) (*Poll, error) {
	oid, err := primitive.ObjectIDFromHex(pollID)
	if err != nil {
		return nil, ErrInvalidPollID
	}

	return s.polls.findByID(ctx, oid)
}

// GetByID returns a public (or owner-enriched) poll view with live counts and voter state.
func (s *Service) GetByID(ctx context.Context, pollID, userID, voterKey, altVoterKey string) (*PollResponse, error) {
	doc, err := s.GetDocument(ctx, pollID)
	if err != nil {
		return nil, err
	}

	isOwner := userID != "" && doc.OwnerID.Hex() == userID
	effStatus := doc.EffectiveStatus(time.Now().UTC())
	// Draft polls are visible only to their owner.
	if effStatus == StatusDraft && !isOwner {
		return nil, ErrPollNotFound
	}

	snap, err := s.GetSnapshot(ctx, doc)
	if err != nil {
		return nil, err
	}

	hasVoted := false
	votedOptionID := ""
	if voterKey != "" || altVoterKey != "" {
		hasVoted, votedOptionID = s.lookupVoteChoice(ctx, doc.ID, voterKey, altVoterKey)
	}

	return s.BuildResponse(doc, snap, isOwner, hasVoted, votedOptionID), nil
}

// ListByOwner returns all polls owned by userID with live total vote counts.
func (s *Service) ListByOwner(ctx context.Context, userID string) ([]PollSummary, error) {
	ownerOID, err := primitive.ObjectIDFromHex(userID)
	if err != nil {
		return nil, ErrForbidden
	}

	docs, err := s.polls.findByOwner(ctx, ownerOID)
	if err != nil {
		return nil, err
	}

	now := time.Now().UTC()
	pollIDs := make([]primitive.ObjectID, len(docs))
	for i := range docs {
		pollIDs[i] = docs[i].ID
	}
	totalsMap, _ := s.results.totals(ctx, pollIDs)
	totals := make([]int64, len(docs))
	var missing []int
	for i := range docs {
		if v, ok := totalsMap[docs[i].ID.Hex()]; ok {
			totals[i] = v
		} else {
			missing = append(missing, i)
		}
	}
	if len(missing) > 0 {
		// Legacy polls predating poll_results: fall back to per-poll snapshots
		// (bounded parallelism) and backfill happens via loadCountsFromMongo.
		var wg sync.WaitGroup
		sem := make(chan struct{}, 8)
		for _, idx := range missing {
			wg.Add(1)
			go func(i int) {
				defer wg.Done()
				sem <- struct{}{}
				defer func() { <-sem }()
				if snap, err := s.GetSnapshot(ctx, &docs[i]); err == nil {
					totals[i] = snap.TotalVotes
				}
			}(idx)
		}
		wg.Wait()
	}
	summaries := make([]PollSummary, 0, len(docs))
	for i := range docs {
		doc := &docs[i]
		total := totals[i]
		summaries = append(summaries, PollSummary{
			ID:                    doc.ID.Hex(),
			Question:              doc.Question,
			Description:           doc.Description,
			OptionCount:           len(doc.Options),
			Status:                doc.EffectiveStatus(now),
			ShowResultsBeforeVote: doc.ShowResultsBeforeVote,
			TotalVotes:            total,
			ShareURL:              s.ShareURL(doc.ID.Hex()),
			ExpiresAt:             doc.ExpiresAt,
			CreatedAt:             doc.CreatedAt.UTC(),
			UpdatedAt:             doc.UpdatedAt.UTC(),
		})
	}
	return summaries, nil
}

// Update modifies an existing poll owned by userID and notifies live viewers.
func (s *Service) Update(ctx context.Context, pollID, userID string, req UpdatePollRequest) (*PollResponse, error) {
	doc, err := s.GetDocument(ctx, pollID)
	if err != nil {
		return nil, err
	}
	if doc.OwnerID.Hex() != userID {
		return nil, ErrForbidden
	}

	now := time.Now().UTC()
	fields := make(map[string]string)
	set := bson.M{}

	if req.Question != nil {
		q := strings.TrimSpace(*req.Question)
		qLen := utf8.RuneCountInString(q)
		if qLen < MinQuestionLen || qLen > MaxQuestionLen {
			fields["question"] = fmt.Sprintf("Question must be between %d and %d characters.", MinQuestionLen, MaxQuestionLen)
		} else {
			doc.Question = q
			set["question"] = q
		}
	}

	if req.Description != nil {
		d := strings.TrimSpace(*req.Description)
		if utf8.RuneCountInString(d) > MaxDescriptionLen {
			fields["description"] = fmt.Sprintf("Description must be %d characters or fewer.", MaxDescriptionLen)
		} else {
			doc.Description = d
			set["description"] = d
		}
	}

	if req.ShowResultsBeforeVote != nil {
		doc.ShowResultsBeforeVote = *req.ShowResultsBeforeVote
		set["show_results_before_vote"] = *req.ShowResultsBeforeVote
	}

	unset := bson.M{}
	if req.ClearExpiresAt {
		doc.ExpiresAt = nil
		unset["expires_at"] = ""
	} else if req.ExpiresAt != nil {
		raw := strings.TrimSpace(*req.ExpiresAt)
		if raw == "" {
			doc.ExpiresAt = nil
			unset["expires_at"] = ""
		} else if parsed, perr := time.Parse(time.RFC3339, raw); perr != nil {
			fields["expires_at"] = "Closing date must be a valid ISO-8601 timestamp."
		} else if doc.ExpiresAt != nil && parsed.UTC().Equal(*doc.ExpiresAt) {
			// Unchanged value (e.g. editing an already-expired poll): keep it
			// instead of rejecting the whole update as a past date.
			set["expires_at"] = doc.ExpiresAt
		} else if parsed2, ferr := parseFutureTime(raw, now); ferr != nil {
			fields["expires_at"] = ferr.Error()
		} else {
			doc.ExpiresAt = parsed2
			set["expires_at"] = parsed2
		}
	}

	if req.Status != nil {
		next := strings.ToLower(strings.TrimSpace(*req.Status))
		switch next {
		case StatusDraft, StatusOpen, StatusClosed:
			if next == StatusDraft && doc.Status != StatusDraft {
				return nil, fmt.Errorf("%w: published polls cannot revert to draft", ErrInvalidTransition)
			}
			if next == StatusOpen && doc.ExpiresAt != nil && !doc.ExpiresAt.After(now) {
				fields["expires_at"] = "Extend or clear the closing date before reopening this poll."
			} else {
				doc.Status = next
				set["status"] = next
			}
		default:
			fields["status"] = "Status must be 'draft', 'open', or 'closed'."
		}
	}

	optionsChanged := false
	var origOptions []Option
	if req.Options != nil {
		newOpts, optErr := validateOptions(*req.Options)
		if optErr != "" {
			fields["options"] = optErr
		} else {
			voteCount, err := s.votes.countByPoll(ctx, doc.ID)
			if err != nil {
				return nil, fmt.Errorf("count votes: %w", err)
			}
			if voteCount > 0 {
				return nil, ErrOptionsLockedByVote
			}
			origOptions = doc.Options
			doc.Options = newOpts
			set["options"] = newOpts
			optionsChanged = true
		}
	}

	if len(fields) > 0 {
		return nil, &FieldValidationError{Fields: fields}
	}

	doc.UpdatedAt = now
	set["updated_at"] = now

	update := bson.M{"$set": set, "$inc": bson.M{"version": 1}}
	if len(unset) > 0 {
		update["$unset"] = unset
	}

	matched, err := s.polls.update(ctx, doc.ID, doc.OwnerID, update)
	if err != nil {
		return nil, err
	}
	if matched == 0 {
		return nil, ErrPollNotFound
	}
	doc.Version++
	_ = s.results.setVersion(ctx, doc.ID, doc.Version)

	if optionsChanged {
		// A vote may have landed between the zero-vote check above and this
		// write. Option IDs are positional, so accepting the edit now would
		// silently reinterpret that vote. Roll the options back and rebuild
		// the cache authoritatively (including the slipped-in vote).
		if vc, cerr := s.votes.countByPoll(ctx, doc.ID); cerr == nil && vc > 0 {
			_, _ = s.polls.update(ctx, doc.ID, doc.OwnerID, bson.M{"$set": bson.M{"options": origOptions}})
			doc.Options = origOptions
			_, _ = s.HydrateAfterVote(ctx, doc)
			return nil, ErrOptionsLockedByVote
		}
		if err := s.cache.InitPoll(ctx, doc); err != nil {
			slog.Warn("reinit_poll_redis_failed", "poll_id", pollID, "err", err)
		}
		zeroCounts := make(map[string]int64, len(doc.Options))
		for _, opt := range doc.Options {
			zeroCounts[opt.ID] = 0
		}
		_ = s.results.reset(ctx, doc.ID, zeroCounts, doc.Version)
	}

	snap, err := s.GetSnapshot(ctx, doc)
	if err != nil {
		return nil, err
	}
	snap.Version = doc.Version

	effStatus := doc.EffectiveStatus(now)
	evType := realtime.EventPollUpdated
	if effStatus == StatusClosed {
		evType = realtime.EventPollClosed
	}
	if err := realtime.Publish(ctx, s.cache.Client(), realtime.Event{
		Type:       evType,
		PollID:     pollID,
		Status:     effStatus,
		Counts:     snap.Counts,
		TotalVotes: snap.TotalVotes,
		Version:    snap.Version,
		ExpiresAt:  doc.ExpiresAt,
		UpdatedAt:  now,
	}); err != nil {
		slog.Warn("publish_poll_updated_failed", "poll_id", pollID, "err", err)
	}

	return s.BuildResponse(doc, snap, true, false, ""), nil
}

// Close marks a poll closed and broadcasts poll_closed over Redis Pub/Sub.
func (s *Service) Close(ctx context.Context, pollID, userID string) (*PollResponse, error) {
	closed := StatusClosed
	return s.Update(ctx, pollID, userID, UpdatePollRequest{Status: &closed})
}

// Delete removes the poll, its votes from MongoDB, and its Redis keys, notifying active viewers.
func (s *Service) Delete(ctx context.Context, pollID, userID string) error {
	doc, err := s.GetDocument(ctx, pollID)
	if err != nil {
		return err
	}
	if doc.OwnerID.Hex() != userID {
		return ErrForbidden
	}

	deleted, err := s.polls.delete(ctx, doc.ID, doc.OwnerID)
	if err != nil {
		return err
	}
	if !deleted {
		return ErrPollNotFound
	}

	if err := s.votes.deleteByPoll(ctx, doc.ID); err != nil {
		slog.Warn("delete_poll_votes_failed", "poll_id", pollID, "err", err)
	}
	_ = s.results.delete(ctx, doc.ID)

	// Publish delete notification before clearing Redis keys.
	_ = realtime.Publish(ctx, s.cache.Client(), realtime.Event{
		Type:      realtime.EventPollDeleted,
		PollID:    pollID,
		Status:    StatusClosed,
		Version:   doc.Version + 1,
		UpdatedAt: time.Now().UTC(),
	})

	if err := s.cache.Delete(ctx, pollID); err != nil {
		slog.Warn("delete_poll_redis_failed", "poll_id", pollID, "err", err)
	}
	return nil
}

// BuildResponse constructs a PollResponse, respecting result privacy for non-owners who haven't voted.
func (s *Service) BuildResponse(doc *Poll, snap *CountsSnapshot, isOwner, hasVoted bool, votedOptionID string) *PollResponse {
	now := time.Now().UTC()
	effStatus := doc.EffectiveStatus(now)
	resultsHidden := !isOwner && !doc.ShowResultsBeforeVote && !hasVoted && effStatus != StatusClosed

	optionsOut := make([]OptionResult, len(doc.Options))
	for i, opt := range doc.Options {
		count := int64(0)
		if !resultsHidden {
			count = snap.Counts[opt.ID]
		}
		optionsOut[i] = OptionResult{
			ID:    opt.ID,
			Text:  opt.Text,
			Count: count,
		}
	}

	totalVotes := snap.TotalVotes
	if resultsHidden {
		totalVotes = 0
	}

	// Only disclose owner_id to the owner: public responses otherwise leak a
	// stable target identifier for impersonation/phishing.
	ownerIDStr := ""
	if isOwner {
		ownerIDStr = doc.OwnerID.Hex()
	}

	return &PollResponse{
		ID:                    doc.ID.Hex(),
		OwnerID:               ownerIDStr,
		Question:              doc.Question,
		Description:           doc.Description,
		Options:               optionsOut,
		Status:                effStatus,
		StoredStatus:          doc.Status,
		ShowResultsBeforeVote: doc.ShowResultsBeforeVote,
		ResultsHidden:         resultsHidden,
		TotalVotes:            totalVotes,
		Version:               snap.Version,
		IsOwner:               isOwner,
		HasVoted:              hasVoted,
		VotedOptionID:         votedOptionID,
		ShareURL:              s.ShareURL(doc.ID.Hex()),
		ExpiresAt:             doc.ExpiresAt,
		CreatedAt:             doc.CreatedAt.UTC(),
		UpdatedAt:             doc.UpdatedAt.UTC(),
	}
}
