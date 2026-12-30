package vote

import (
	"time"

	"go.mongodb.org/mongo-driver/bson/primitive"
)

// Vote is the immutable MongoDB vote record.
type Vote struct {
	ID        primitive.ObjectID `bson:"_id,omitempty"`
	PollID    primitive.ObjectID `bson:"poll_id"`
	OptionID  string             `bson:"option_id"`
	VoterKey  string             `bson:"voter_key"`
	CreatedAt time.Time          `bson:"created_at"`
}

// VoteRequest defines the payload for POST /api/polls/:id/vote.
type VoteRequest struct {
	OptionID string `json:"option_id"`
}
