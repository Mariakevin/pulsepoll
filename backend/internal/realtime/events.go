package realtime

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/redis/go-redis/v9"
)

const (
	EventSnapshot    = "snapshot"
	EventVoteUpdated = "vote_updated"
	EventPollUpdated = "poll_updated"
	EventPollClosed  = "poll_closed"
	EventPollDeleted = "poll_deleted"
	EventResync      = "resync"
)

// Event is the JSON payload published on Redis Pub/Sub and forwarded over SSE.
type Event struct {
	Type          string           `json:"type"`
	PollID        string           `json:"poll_id"`
	Status        string           `json:"status,omitempty"`
	Counts        map[string]int64 `json:"counts,omitempty"`
	TotalVotes    int64            `json:"total_votes"`
	Version       int64            `json:"version"`
	ResultsHidden bool             `json:"results_hidden,omitempty"`
	LastOptionID  string           `json:"last_option_id,omitempty"`
	ExpiresAt     *time.Time       `json:"expires_at,omitempty"`
	UpdatedAt     time.Time        `json:"updated_at"`
}

// PollChannel returns the Redis Pub/Sub channel name for a poll.
func PollChannel(pollID string) string {
	return "channel:poll:" + pollID
}

// Publish marshals and publishes a realtime event to the poll's Redis channel.
func Publish(ctx context.Context, rdb *redis.Client, event Event) error {
	if event.UpdatedAt.IsZero() {
		event.UpdatedAt = time.Now().UTC()
	}
	payload, err := json.Marshal(event)
	if err != nil {
		return fmt.Errorf("marshal realtime event: %w", err)
	}
	return rdb.Publish(ctx, PollChannel(event.PollID), payload).Err()
}
