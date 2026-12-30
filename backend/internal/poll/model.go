package poll

import (
	"time"

	"go.mongodb.org/mongo-driver/bson/primitive"
)

const (
	StatusDraft  = "draft"
	StatusOpen   = "open"
	StatusClosed = "closed"
)

// Option represents a single selectable choice in a poll.
type Option struct {
	ID   string `bson:"id" json:"id"`
	Text string `bson:"text" json:"text"`
}

// Poll is the durable MongoDB poll document.
type Poll struct {
	ID                    primitive.ObjectID `bson:"_id,omitempty"`
	OwnerID               primitive.ObjectID `bson:"owner_id"`
	Question              string             `bson:"question"`
	Description           string             `bson:"description"`
	Options               []Option           `bson:"options"`
	Status                string             `bson:"status"`
	ShowResultsBeforeVote bool               `bson:"show_results_before_vote"`
	ExpiresAt             *time.Time         `bson:"expires_at,omitempty"`
	// Version is the durable monotonic mutation counter (incremented on every
	// vote and poll update). Clients dedupe/reorder SSE events by it; Redis
	// holds only a cached copy seeded from this document.
	Version   int64     `bson:"version"`
	CreatedAt time.Time `bson:"created_at"`
	UpdatedAt time.Time `bson:"updated_at"`
}

// PollResult is the materialized vote-count read model (one doc per poll).
// Updated atomically ($inc) on every vote; dashboard listing and Mongo-side
// snapshot fallback read it directly instead of aggregating all votes.
type PollResult struct {
	ID         primitive.ObjectID `bson:"_id" json:"-"`
	Counts     map[string]int64   `bson:"counts"`
	TotalVotes int64              `bson:"total_votes"`
	Version    int64              `bson:"version"`
	UpdatedAt  time.Time          `bson:"updated_at"`
}

// EffectiveStatus returns "closed" automatically once expires_at has passed.
func (p *Poll) EffectiveStatus(now time.Time) string {
	if p.Status == StatusClosed {
		return StatusClosed
	}
	if p.Status == StatusOpen && p.ExpiresAt != nil && !now.Before(*p.ExpiresAt) {
		return StatusClosed
	}
	return p.Status
}

// OptionResult pairs a poll option with its live vote count (omitted when hidden).
type OptionResult struct {
	ID    string `json:"id"`
	Text  string `json:"text"`
	Count int64  `json:"count"`
}

// PollResponse is the full JSON representation of a poll returned to clients.
type PollResponse struct {
	ID                    string         `json:"id"`
	OwnerID               string         `json:"owner_id"`
	Question              string         `json:"question"`
	Description           string         `json:"description"`
	Options               []OptionResult `json:"options"`
	Status                string         `json:"status"`
	StoredStatus          string         `json:"stored_status"`
	ShowResultsBeforeVote bool           `json:"show_results_before_vote"`
	ResultsHidden         bool           `json:"results_hidden"`
	TotalVotes            int64          `json:"total_votes"`
	Version               int64          `json:"version"`
	IsOwner               bool           `json:"is_owner"`
	HasVoted              bool           `json:"has_voted"`
	VotedOptionID         string         `json:"voted_option_id,omitempty"`
	ShareURL              string         `json:"share_url"`
	ExpiresAt             *time.Time     `json:"expires_at,omitempty"`
	CreatedAt             time.Time      `json:"created_at"`
	UpdatedAt             time.Time      `json:"updated_at"`
}

// PollSummary is a concise poll view for the owner dashboard.
type PollSummary struct {
	ID                    string     `json:"id"`
	Question              string     `json:"question"`
	Description           string     `json:"description"`
	OptionCount           int        `json:"option_count"`
	Status                string     `json:"status"`
	ShowResultsBeforeVote bool       `json:"show_results_before_vote"`
	TotalVotes            int64      `json:"total_votes"`
	ShareURL              string     `json:"share_url"`
	ExpiresAt             *time.Time `json:"expires_at,omitempty"`
	CreatedAt             time.Time  `json:"created_at"`
	UpdatedAt             time.Time  `json:"updated_at"`
}

// CreatePollRequest defines the payload for POST /api/polls.
type CreatePollRequest struct {
	Question              string   `json:"question"`
	Description           string   `json:"description"`
	Options               []string `json:"options"`
	Status                string   `json:"status"`
	ShowResultsBeforeVote *bool    `json:"show_results_before_vote"`
	ExpiresAt             *string  `json:"expires_at"`
}

// UpdatePollRequest defines the payload for PATCH /api/polls/:id.
type UpdatePollRequest struct {
	Question              *string   `json:"question"`
	Description           *string   `json:"description"`
	Options               *[]string `json:"options"`
	Status                *string   `json:"status"`
	ShowResultsBeforeVote *bool     `json:"show_results_before_vote"`
	ExpiresAt             *string   `json:"expires_at"`
	ClearExpiresAt        bool      `json:"clear_expires_at"`
}
