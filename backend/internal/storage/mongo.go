package storage

import (
	"context"
	"fmt"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
	"go.mongodb.org/mongo-driver/mongo/readpref"
)

// Mongo wraps a MongoDB client and database handle.
type Mongo struct {
	Client *mongo.Client
	DB     *mongo.Database
}

// NewMongo connects to MongoDB, pings it, and ensures all required indexes exist.
func NewMongo(ctx context.Context, uri, dbName string) (*Mongo, error) {
	clientOpts := options.Client().
		ApplyURI(uri).
		SetConnectTimeout(10 * time.Second).
		SetServerSelectionTimeout(10 * time.Second).
		SetMaxPoolSize(50)

	client, err := mongo.Connect(ctx, clientOpts)
	if err != nil {
		return nil, fmt.Errorf("connect mongodb: %w", err)
	}

	pingCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if err := client.Ping(pingCtx, readpref.Primary()); err != nil {
		_ = client.Disconnect(context.Background())
		return nil, fmt.Errorf("ping mongodb: %w", err)
	}

	m := &Mongo{
		Client: client,
		DB:     client.Database(dbName),
	}

	if err := m.ensureIndexes(ctx); err != nil {
		_ = client.Disconnect(context.Background())
		return nil, fmt.Errorf("ensure mongodb indexes: %w", err)
	}

	return m, nil
}

// ensureIndexes creates unique and supporting indexes idempotently.
func (m *Mongo) ensureIndexes(ctx context.Context) error {
	idxCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()

	// users: unique email
	if _, err := m.DB.Collection("users").Indexes().CreateOne(idxCtx, mongo.IndexModel{
		Keys:    bson.D{{Key: "email", Value: 1}},
		Options: options.Index().SetUnique(true).SetName("uniq_users_email"),
	}); err != nil {
		return fmt.Errorf("users email index: %w", err)
	}

	// polls: owner_id + created_at for dashboard listing
	if _, err := m.DB.Collection("polls").Indexes().CreateMany(idxCtx, []mongo.IndexModel{
		{
			Keys:    bson.D{{Key: "owner_id", Value: 1}, {Key: "created_at", Value: -1}},
			Options: options.Index().SetName("idx_polls_owner_created"),
		},
		{
			Keys:    bson.D{{Key: "created_at", Value: -1}},
			Options: options.Index().SetName("idx_polls_created_at"),
		},
	}); err != nil {
		return fmt.Errorf("polls indexes: %w", err)
	}

	// votes: unique (poll_id, voter_key) enforces duplicate protection durably
	if _, err := m.DB.Collection("votes").Indexes().CreateMany(idxCtx, []mongo.IndexModel{
		{
			Keys:    bson.D{{Key: "poll_id", Value: 1}, {Key: "voter_key", Value: 1}},
			Options: options.Index().SetUnique(true).SetName("uniq_votes_poll_voter"),
		},
		{
			Keys:    bson.D{{Key: "poll_id", Value: 1}, {Key: "option_id", Value: 1}},
			Options: options.Index().SetName("idx_votes_poll_option"),
		},
		{
			Keys:    bson.D{{Key: "poll_id", Value: 1}, {Key: "created_at", Value: -1}},
			Options: options.Index().SetName("idx_votes_poll_created"),
		},
	}); err != nil {
		return fmt.Errorf("votes indexes: %w", err)
	}

	return nil
}

// Ping verifies MongoDB connectivity.
func (m *Mongo) Ping(ctx context.Context) error {
	return m.Client.Ping(ctx, readpref.Primary())
}

// Close disconnects the MongoDB client cleanly.
func (m *Mongo) Close(ctx context.Context) error {
	return m.Client.Disconnect(ctx)
}
