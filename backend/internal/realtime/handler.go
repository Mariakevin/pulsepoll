package realtime

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/pulsepoll/backend/internal/httpx"
)

// SnapshotState captures the current state of a poll needed to initialize and filter an SSE stream.
type SnapshotState struct {
	PollID                string
	Status                string
	ShowResultsBeforeVote bool
	IsOwner               bool
	HasVoted              bool
	Counts                map[string]int64
	TotalVotes            int64
	Version               int64
	ExpiresAt             *time.Time
	UpdatedAt             time.Time
}

// SnapshotProvider resolves poll snapshots and voter status for SSE streams.
type SnapshotProvider interface {
	GetStreamSnapshot(ctx context.Context, pollID, userID, voterKey, altVoterKey string) (*SnapshotState, error)
	HasVoted(ctx context.Context, pollID, voterKey, altVoterKey string) bool
}

// VoterKeyResolver extracts the stable viewer identity from a request (without requiring a vote).
type VoterKeyResolver func(c *gin.Context) string

// Handler serves Server-Sent Events (SSE) for live poll updates.
type Handler struct {
	hub      *Hub
	provider SnapshotProvider
	voterKey VoterKeyResolver
	altKey   VoterKeyResolver
	userID   func(c *gin.Context) string
}

// NewHandler creates an SSE Handler.
func NewHandler(hub *Hub, provider SnapshotProvider, userIDFn func(c *gin.Context) string, voterKeyFn VoterKeyResolver, altKeyFn VoterKeyResolver) *Handler {
	return &Handler{
		hub:      hub,
		provider: provider,
		userID:   userIDFn,
		voterKey: voterKeyFn,
		altKey:   altKeyFn,
	}
}

// Bounds concurrent SSE streams per instance so vanished/slow clients (or an
// attacker rotating IPs) cannot accumulate goroutines/connections without limit.
const maxConcurrentStreams = 256

var streamSemaphore = make(chan struct{}, maxConcurrentStreams)

// StreamEvents handles GET /api/polls/:id/events.
func (h *Handler) StreamEvents(c *gin.Context) {
	pollID := c.Param("id")
	userID := ""
	if h.userID != nil {
		userID = h.userID(c)
	}
	voterKey := ""
	if h.voterKey != nil {
		voterKey = h.voterKey(c)
	}
	altVoterKey := ""
	if h.altKey != nil {
		altVoterKey = h.altKey(c)
	}

	select {
	case streamSemaphore <- struct{}{}:
		defer func() { <-streamSemaphore }()
	default:
		httpx.JSONError(c, http.StatusServiceUnavailable, "TOO_MANY_STREAMS", "Too many live streams. Please retry shortly.")
		return
	}

	// Verify poll exists and subscribe BEFORE loading the initial snapshot
	// so no vote published between snapshot load and subscribe can be missed.
	eventsCh, unsubscribe := h.hub.Subscribe(pollID)
	defer unsubscribe()

	snap, err := h.provider.GetStreamSnapshot(c.Request.Context(), pollID, userID, voterKey, altVoterKey)
	if err != nil {
		httpx.JSONError(c, http.StatusNotFound, "POLL_NOT_FOUND", "Poll not found.")
		return
	}

	// Disable server WriteTimeout for this long-lived SSE connection.
	if rc := http.NewResponseController(c.Writer); rc != nil {
		_ = rc.SetWriteDeadline(time.Time{})
	}

	hdr := c.Writer.Header()
	hdr.Set("Content-Type", "text/event-stream")
	hdr.Set("Cache-Control", "no-cache, no-transform")
	hdr.Set("Connection", "keep-alive")
	hdr.Set("X-Accel-Buffering", "no")
	c.Status(http.StatusOK)

	showResultsBeforeVote := snap.ShowResultsBeforeVote
	isOwner := snap.IsOwner
	hasVoted := snap.HasVoted
	canViewCounts := func(status string) bool {
		return isOwner || showResultsBeforeVote || hasVoted || status == "closed"
	}

	initialEvent := Event{
		Type:      EventSnapshot,
		PollID:    snap.PollID,
		Status:    snap.Status,
		ExpiresAt: snap.ExpiresAt,
		UpdatedAt: snap.UpdatedAt,
	}
	if canViewCounts(snap.Status) {
		initialEvent.Counts = snap.Counts
		initialEvent.TotalVotes = snap.TotalVotes
		initialEvent.Version = snap.Version
	} else {
		initialEvent.ResultsHidden = true
	}
	lastVersion := initialEvent.Version

	if err := writeSSEEvent(c.Writer, initialEvent); err != nil {
		return
	}
	c.Writer.Flush()

	heartbeat := time.NewTicker(20 * time.Second)
	defer heartbeat.Stop()
	// Cap stream lifetime so auth is revalidated on reconnect and stale
	// streams cannot live forever; EventSource reconnects automatically.
	lifetime := time.NewTicker(10 * time.Minute)
	defer lifetime.Stop()

	ctx := c.Request.Context()
	for {
		select {
		case <-ctx.Done():
			return
		case <-lifetime.C:
			return
		case <-h.hub.Done():
			return
		case <-heartbeat.C:
			if _, err := io.WriteString(c.Writer, ": ping\n\n"); err != nil {
				return
			}
			c.Writer.Flush()
		case ev, ok := <-eventsCh:
			if !ok {
				return
			}
			if ev.Type == EventPollUpdated {
				// Re-check visibility settings after an owner edits the poll.
				if latest, err := h.provider.GetStreamSnapshot(ctx, pollID, userID, voterKey, altVoterKey); err == nil {
					showResultsBeforeVote = latest.ShowResultsBeforeVote
					hasVoted = latest.HasVoted
					ev.Counts = latest.Counts
					ev.TotalVotes = latest.TotalVotes
					ev.Status = latest.Status
					ev.ExpiresAt = latest.ExpiresAt
					ev.Version = latest.Version
				}
			}

			if ev.Type == EventVoteUpdated && !canViewCounts(ev.Status) && voterKey != "" {
				// If the viewer just voted in another tab with the same identity, unlock counts.
				if h.provider.HasVoted(ctx, pollID, voterKey, altVoterKey) {
					hasVoted = true
				}
			}

			outgoing := ev
			if (outgoing.Type == EventVoteUpdated || outgoing.Type == EventPollUpdated) && !canViewCounts(outgoing.Status) {
				outgoing.Counts = nil
				outgoing.TotalVotes = 0
				outgoing.Version = 0
				outgoing.LastOptionID = ""
				outgoing.ResultsHidden = true
			}

			// Drop out-of-order stale vote events: concurrent voters publish
			// after their increments without global sequencing, so a staler
			// event can arrive after a newer one and regress the UI.
			if ev.Type == EventVoteUpdated && canViewCounts(ev.Status) && ev.Version > 0 {
				if lastVersion > 0 && ev.Version <= lastVersion {
					continue
				}
				lastVersion = ev.Version
			}

			if err := writeSSEEvent(c.Writer, outgoing); err != nil {
				return
			}
			c.Writer.Flush()

			if ev.Type == EventPollDeleted || ev.Type == EventPollClosed {
				return
			}
		}
	}
}

func writeSSEEvent(w http.ResponseWriter, ev Event) error {
	payload, err := json.Marshal(ev)
	if err != nil {
		return err
	}
	_, err = fmt.Fprintf(w, "event: %s\ndata: %s\n\n", ev.Type, payload)
	return err
}
