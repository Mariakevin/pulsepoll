package poll

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/pulsepoll/backend/internal/realtime"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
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
	polls        *mongo.Collection
	votes        *mongo.Collection
	cache        *Cache
	publicAppURL string
}

// NewService creates a poll Service.
func NewService(db *mongo.Database, cache *Cache, publicAppURL string) *Service {
	return &Service{
		polls:        db.Collection("polls"),
		votes:        db.Collection("votes"),
		cache:        cache,
		publicAppURL: strings.TrimRight(publicAppURL, "/"),
	}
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

	if _, err := s.polls.InsertOne(ctx, doc); err != nil {
		return nil, fmt.Errorf("insert poll: %w", err)
	}

	if err := s.cache.InitPoll(ctx, doc); err != nil {
		slog.Warn("init_poll_redis_failed", "poll_id", doc.ID.Hex(), "err", err)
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

	var doc Poll
	err = s.polls.FindOne(ctx, bson.M{"_id": oid}).Decode(&doc)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, ErrPollNotFound
		}
		return nil, fmt.Errorf("find poll: %w", err)
	}
	return &doc, nil
}

// GetSnapshot returns the poll's live vote counts from Redis, hydrating from MongoDB on cache miss.
func (s *Service) GetSnapshot(ctx context.Context, doc *Poll) (*CountsSnapshot, error) {
	if snap, warm, err := s.cache.ReadWarmSnapshot(ctx, doc); err == nil && warm {
		return snap, nil
	} else if err != nil {
		slog.Warn("redis_read_snapshot_failed", "poll_id", doc.ID.Hex(), "err", err)
		return s.loadCountsFromMongo(ctx, doc)
	}

	return s.HydrateFromMongo(ctx, doc)
}

// HydrateFromMongo rebuilds Redis counts and voters set from MongoDB (the durable source of truth).
func (s *Service) HydrateFromMongo(ctx context.Context, doc *Poll) (*CountsSnapshot, error) {
	pollID := doc.ID.Hex()
	token, locked := s.cache.AcquireHydrateLock(ctx, pollID)
	if !locked {
		// Another request is hydrating right now; wait briefly and read warm cache.
		for i := 0; i < 10; i++ {
			select {
			case <-ctx.Done():
				return s.loadCountsFromMongo(ctx, doc)
			case <-time.After(50 * time.Millisecond):
			}
			if snap, warm, err := s.cache.ReadWarmSnapshot(ctx, doc); err == nil && warm {
				return snap, nil
			}
		}
		return s.loadCountsFromMongo(ctx, doc)
	}
	defer s.cache.ReleaseHydrateLock(ctx, pollID, token)

	// Double-check after acquiring lock.
	if snap, warm, err := s.cache.ReadWarmSnapshot(ctx, doc); err == nil && warm {
		return snap, nil
	}

	snap, err := s.loadCountsFromMongo(ctx, doc)
	if err != nil {
		return nil, err
	}
	voters, err := s.loadVotersFromMongo(ctx, doc.ID)
	if err != nil {
		return nil, err
	}

	ver, err := s.cache.Hydrate(ctx, doc, snap.Counts, voters)
	if err != nil {
		slog.Warn("redis_hydrate_failed", "poll_id", pollID, "err", err)
		return snap, nil
	}
	snap.Version = ver
	return snap, nil
}

// GetByID returns a public (or owner-enriched) poll view with live counts and voter state.
func (s *Service) GetByID(ctx context.Context, pollID, userID, voterKey string) (*PollResponse, error) {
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
	if voterKey != "" {
		hasVoted, votedOptionID = s.lookupVoteChoice(ctx, doc.ID, voterKey)
	}

	return s.BuildResponse(doc, snap, isOwner, hasVoted, votedOptionID), nil
}

// ListByOwner returns all polls owned by userID with live total vote counts.
func (s *Service) ListByOwner(ctx context.Context, userID string) ([]PollSummary, error) {
	ownerOID, err := primitive.ObjectIDFromHex(userID)
	if err != nil {
		return nil, ErrForbidden
	}

	opts := options.Find().SetSort(bson.D{{Key: "created_at", Value: -1}}).SetLimit(100)
	cursor, err := s.polls.Find(ctx, bson.M{"owner_id": ownerOID}, opts)
	if err != nil {
		return nil, fmt.Errorf("list polls: %w", err)
	}
	defer cursor.Close(ctx)

	var docs []Poll
	if err := cursor.All(ctx, &docs); err != nil {
		return nil, fmt.Errorf("decode polls: %w", err)
	}

	now := time.Now().UTC()
	summaries := make([]PollSummary, 0, len(docs))
	for i := range docs {
		doc := &docs[i]
		var total int64
		if snap, err := s.GetSnapshot(ctx, doc); err == nil {
			total = snap.TotalVotes
		}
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
		} else {
			parsed, err := parseFutureTime(raw, now)
			if err != nil {
				fields["expires_at"] = err.Error()
			} else {
				doc.ExpiresAt = parsed
				set["expires_at"] = parsed
			}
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
	if req.Options != nil {
		newOpts, optErr := validateOptions(*req.Options)
		if optErr != "" {
			fields["options"] = optErr
		} else {
			voteCount, err := s.votes.CountDocuments(ctx, bson.M{"poll_id": doc.ID})
			if err != nil {
				return nil, fmt.Errorf("count votes: %w", err)
			}
			if voteCount > 0 {
				return nil, ErrOptionsLockedByVote
			}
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

	update := bson.M{"$set": set}
	if len(unset) > 0 {
		update["$unset"] = unset
	}

	if _, err := s.polls.UpdateOne(ctx, bson.M{"_id": doc.ID, "owner_id": doc.OwnerID}, update); err != nil {
		return nil, fmt.Errorf("update poll: %w", err)
	}

	if optionsChanged {
		if err := s.cache.InitPoll(ctx, doc); err != nil {
			slog.Warn("reinit_poll_redis_failed", "poll_id", pollID, "err", err)
		}
	}

	snap, err := s.GetSnapshot(ctx, doc)
	if err != nil {
		return nil, err
	}
	snap.Version = s.cache.BumpVersion(ctx, pollID)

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

	res, err := s.polls.DeleteOne(ctx, bson.M{"_id": doc.ID, "owner_id": doc.OwnerID})
	if err != nil {
		return fmt.Errorf("delete poll: %w", err)
	}
	if res.DeletedCount == 0 {
		return ErrPollNotFound
	}

	if _, err := s.votes.DeleteMany(ctx, bson.M{"poll_id": doc.ID}); err != nil {
		slog.Warn("delete_poll_votes_failed", "poll_id", pollID, "err", err)
	}

	// Publish delete notification before clearing Redis keys.
	_ = realtime.Publish(ctx, s.cache.Client(), realtime.Event{
		Type:      realtime.EventPollDeleted,
		PollID:    pollID,
		Status:    StatusClosed,
		Version:   time.Now().UnixMilli(),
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

	return &PollResponse{
		ID:                    doc.ID.Hex(),
		OwnerID:               doc.OwnerID.Hex(),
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

// GetStreamSnapshot implements realtime.SnapshotProvider.
func (s *Service) GetStreamSnapshot(ctx context.Context, pollID, userID, voterKey string) (*realtime.SnapshotState, error) {
	doc, err := s.GetDocument(ctx, pollID)
	if err != nil {
		return nil, err
	}

	isOwner := userID != "" && doc.OwnerID.Hex() == userID
	effStatus := doc.EffectiveStatus(time.Now().UTC())
	if effStatus == StatusDraft && !isOwner {
		return nil, ErrPollNotFound
	}

	snap, err := s.GetSnapshot(ctx, doc)
	if err != nil {
		return nil, err
	}

	hasVoted := false
	if voterKey != "" {
		hasVoted = s.HasVoted(ctx, pollID, voterKey)
	}

	return &realtime.SnapshotState{
		PollID:                doc.ID.Hex(),
		Status:                effStatus,
		ShowResultsBeforeVote: doc.ShowResultsBeforeVote,
		IsOwner:               isOwner,
		HasVoted:              hasVoted,
		Counts:                snap.Counts,
		TotalVotes:            snap.TotalVotes,
		Version:               snap.Version,
		ExpiresAt:             doc.ExpiresAt,
		UpdatedAt:             doc.UpdatedAt.UTC(),
	}, nil
}

// HasVoted implements realtime.SnapshotProvider using Redis first and MongoDB as fallback.
func (s *Service) HasVoted(ctx context.Context, pollID, voterKey string) bool {
	if voterKey == "" {
		return false
	}
	if found, warm, err := s.cache.HasVoter(ctx, pollID, voterKey); err == nil && warm {
		return found
	}
	oid, err := primitive.ObjectIDFromHex(pollID)
	if err != nil {
		return false
	}
	voted, _ := s.lookupVoteChoice(ctx, oid, voterKey)
	return voted
}

func (s *Service) lookupVoteChoice(ctx context.Context, pollOID primitive.ObjectID, voterKey string) (bool, string) {
	var record struct {
		OptionID string `bson:"option_id"`
	}
	err := s.votes.FindOne(ctx, bson.M{"poll_id": pollOID, "voter_key": voterKey}).Decode(&record)
	if err != nil {
		return false, ""
	}
	return true, record.OptionID
}

func (s *Service) loadCountsFromMongo(ctx context.Context, doc *Poll) (*CountsSnapshot, error) {
	pipeline := mongo.Pipeline{
		{{Key: "$match", Value: bson.M{"poll_id": doc.ID}}},
		{{Key: "$group", Value: bson.M{"_id": "$option_id", "count": bson.M{"$sum": 1}}}},
	}
	cursor, err := s.votes.Aggregate(ctx, pipeline)
	if err != nil {
		return nil, fmt.Errorf("aggregate vote counts: %w", err)
	}
	defer cursor.Close(ctx)

	counts := make(map[string]int64, len(doc.Options))
	for _, opt := range doc.Options {
		counts[opt.ID] = 0
	}

	var rows []struct {
		ID    string `bson:"_id"`
		Count int64  `bson:"count"`
	}
	if err := cursor.All(ctx, &rows); err != nil {
		return nil, fmt.Errorf("decode vote counts: %w", err)
	}

	var total int64
	for _, row := range rows {
		if _, ok := counts[row.ID]; ok {
			counts[row.ID] = row.Count
			total += row.Count
		}
	}

	return &CountsSnapshot{
		Counts:     counts,
		TotalVotes: total,
		Version:    total,
	}, nil
}

func (s *Service) loadVotersFromMongo(ctx context.Context, pollOID primitive.ObjectID) ([]string, error) {
	raw, err := s.votes.Distinct(ctx, "voter_key", bson.M{"poll_id": pollOID})
	if err != nil {
		return nil, fmt.Errorf("load voter keys: %w", err)
	}
	voters := make([]string, 0, len(raw))
	for _, item := range raw {
		if s, ok := item.(string); ok && s != "" {
			voters = append(voters, s)
		}
	}
	return voters, nil
}
