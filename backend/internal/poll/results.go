package poll

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/pulsepoll/backend/internal/realtime"
	"go.mongodb.org/mongo-driver/bson/primitive"
)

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
	return s.hydrateFromMongo(ctx, doc, false)
}

// HydrateAfterVote rebuilds the cache authoritatively after a vote was just
// committed to MongoDB. Unlike HydrateFromMongo it never trusts a warm
// snapshot written by a hydrator that started before that vote landed; it
// waits for any in-flight hydration, then rebuilds under its own lock.
func (s *Service) HydrateAfterVote(ctx context.Context, doc *Poll) (*CountsSnapshot, error) {
	return s.hydrateFromMongo(ctx, doc, true)
}

// hydrateFromMongo coalesces concurrent hydrations for the same poll
// (singleflight) before delegating to doHydrateFromMongo. The shared work
// runs under the first caller's context; other callers may abandon via ctx.
func (s *Service) hydrateFromMongo(ctx context.Context, doc *Poll, force bool) (*CountsSnapshot, error) {
	key := doc.ID.Hex()
	if force {
		key += "#force"
	}
	ch := s.hydrateGroup.DoChan(key, func() (any, error) {
		return s.doHydrateFromMongo(ctx, doc, force)
	})
	select {
	case <-ctx.Done():
		return s.loadCountsFromMongo(ctx, doc)
	case res := <-ch:
		if res.Err != nil {
			return nil, res.Err
		}
		snap, _ := res.Val.(*CountsSnapshot)
		if snap == nil {
			return s.loadCountsFromMongo(ctx, doc)
		}
		return snap, nil
	}
}

func (s *Service) doHydrateFromMongo(ctx context.Context, doc *Poll, force bool) (*CountsSnapshot, error) {
	pollID := doc.ID.Hex()
	token, locked := s.cache.AcquireHydrateLock(ctx, pollID)
	if !locked {
		if force {
			// Poll for the lock (bounded) so our rebuild cannot be overwritten
			// by the in-flight hydrator (fencing in Cache.Hydrate also guards).
			for i := 0; i < 100 && ctx.Err() == nil; i++ {
				time.Sleep(50 * time.Millisecond)
				if token, locked = s.cache.AcquireHydrateLock(ctx, pollID); locked {
					break
				}
			}
			if !locked {
				return s.loadCountsFromMongo(ctx, doc)
			}
		} else {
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
	}
	defer s.cache.ReleaseHydrateLock(ctx, pollID, token)

	// Double-check after acquiring lock (non-force only: a force rebuild must
	// re-read MongoDB even if the previous hydrator just warmed the cache).
	if !force {
		if snap, warm, err := s.cache.ReadWarmSnapshot(ctx, doc); err == nil && warm {
			return snap, nil
		}
	}

	snap, err := s.loadCountsFromMongo(ctx, doc)
	if err != nil {
		return nil, err
	}
	choices, err := s.loadChoicesFromMongo(ctx, doc.ID)
	if err != nil {
		return nil, err
	}
	voters := make([]string, 0, len(choices))
	for vk := range choices {
		voters = append(voters, vk)
	}

	ver, err := s.cache.Hydrate(ctx, doc, snap.Counts, voters, choices, token)
	if err != nil {
		if errors.Is(err, ErrStaleHydrate) {
			if warmSnap, warm, werr := s.cache.ReadWarmSnapshot(ctx, doc); werr == nil && warm {
				return warmSnap, nil
			}
			return s.loadCountsFromMongo(ctx, doc)
		}
		slog.Warn("redis_hydrate_failed", "poll_id", pollID, "err", err)
		return snap, nil
	}
	snap.Version = ver
	return snap, nil
}

// GetStreamSnapshot implements realtime.SnapshotProvider.
func (s *Service) GetStreamSnapshot(ctx context.Context, pollID, userID, voterKey, altVoterKey string) (*realtime.SnapshotState, error) {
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
	if voterKey != "" || altVoterKey != "" {
		hasVoted = s.HasVoted(ctx, pollID, voterKey, altVoterKey)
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
func (s *Service) HasVoted(ctx context.Context, pollID, voterKey, altVoterKey string) bool {
	if voterKey == "" && altVoterKey == "" {
		return false
	}
	if voterKey == "" {
		voterKey = altVoterKey
	}
	voterKey = s.deriveKey(pollID, voterKey)
	if found, warm, err := s.cache.HasVoter(ctx, pollID, voterKey); err == nil && warm {
		return found
	}
	oid, err := primitive.ObjectIDFromHex(pollID)
	if err != nil {
		return false
	}
	voted, _ := s.lookupVoteChoice(ctx, oid, voterKey, altVoterKey)
	return voted
}

func (s *Service) lookupVoteChoice(ctx context.Context, pollOID primitive.ObjectID, voterKeys ...string) (bool, string) {
	seen := make(map[string]struct{}, len(voterKeys))
	for _, raw := range voterKeys {
		if raw == "" {
			continue
		}
		voterKey := s.deriveKey(pollOID.Hex(), raw)
		if _, dup := seen[voterKey]; dup {
			continue
		}
		seen[voterKey] = struct{}{}
		if optID, found, warm, err := s.cache.GetVoteChoice(ctx, pollOID.Hex(), voterKey); err == nil && warm {
			if found {
				return true, optID
			}
			continue
		}
		optID, found, ferr := s.votes.findChoice(ctx, pollOID, voterKey)
		if ferr == nil && found {
			return true, optID
		}
	}
	return false, ""
}

func (s *Service) loadCountsFromMongo(ctx context.Context, doc *Poll) (*CountsSnapshot, error) {
	// Fast path: materialized read model (maintained atomically per vote).
	if res, found, rerr := s.results.get(ctx, doc.ID); rerr == nil && found {
		counts := make(map[string]int64, len(doc.Options))
		var total int64
		for _, opt := range doc.Options {
			counts[opt.ID] = res.Counts[opt.ID]
			total += res.Counts[opt.ID]
		}
		return &CountsSnapshot{Counts: counts, TotalVotes: total, Version: doc.Version}, nil
	}

	rawCounts, _, err := s.votes.countsByPoll(ctx, doc.ID)
	if err != nil {
		return nil, err
	}
	counts := make(map[string]int64, len(doc.Options))
	var total int64
	for _, opt := range doc.Options {
		counts[opt.ID] = rawCounts[opt.ID]
		total += rawCounts[opt.ID]
	}
	// Backfill the read model for legacy polls.
	_ = s.results.reset(ctx, doc.ID, counts, doc.Version)

	return &CountsSnapshot{
		Counts:     counts,
		TotalVotes: total,
		Version:    doc.Version,
	}, nil
}

// ApplyVoteResult atomically increments the materialized counters for one
// committed vote. Best-effort from the caller's perspective: MongoDB votes
// and Redis remain authoritative, and a missing result doc is rebuilt on
// the next loadCountsFromMongo backfill.
func (s *Service) ApplyVoteResult(ctx context.Context, pollID, optionID string, version int64) error {
	oid, err := primitive.ObjectIDFromHex(pollID)
	if err != nil {
		return ErrPollNotFound
	}
	return s.results.increment(ctx, oid, optionID, version)
}

func (s *Service) loadChoicesFromMongo(ctx context.Context, pollOID primitive.ObjectID) (map[string]string, error) {
	return s.votes.choicesByPoll(ctx, pollOID)
}
