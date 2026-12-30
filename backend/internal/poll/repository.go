package poll

import (
	"context"
	"errors"
	"fmt"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

// pollRepository abstracts poll document persistence so the service layer can
// be unit-tested without MongoDB and storage details stay in one place.
type pollRepository interface {
	findByID(ctx context.Context, id primitive.ObjectID) (*Poll, error)
	findByOwner(ctx context.Context, ownerID primitive.ObjectID) ([]Poll, error)
	insert(ctx context.Context, doc *Poll) error
	update(ctx context.Context, id, ownerID primitive.ObjectID, update bson.M) (matched int64, err error)
	incVersion(ctx context.Context, id primitive.ObjectID) (int64, error)
	delete(ctx context.Context, id, ownerID primitive.ObjectID) (bool, error)
}

// voteRepository abstracts the read side of vote records used by the poll
// service (aggregation, choices, counts). Vote writes stay in vote.Service,
// which owns the immutable vote documents.
type voteRepository interface {
	countByPoll(ctx context.Context, pollID primitive.ObjectID) (int64, error)
	countsByPoll(ctx context.Context, pollID primitive.ObjectID) (map[string]int64, int64, error)
	choicesByPoll(ctx context.Context, pollID primitive.ObjectID) (map[string]string, error)
	findChoice(ctx context.Context, pollID primitive.ObjectID, voterKey string) (string, bool, error)
	deleteByPoll(ctx context.Context, pollID primitive.ObjectID) error
}

type mongoPollRepository struct{ col *mongo.Collection }

func (r *mongoPollRepository) findByID(ctx context.Context, id primitive.ObjectID) (*Poll, error) {
	var doc Poll
	err := r.col.FindOne(ctx, bson.M{"_id": id}).Decode(&doc)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, ErrPollNotFound
		}
		return nil, fmt.Errorf("find poll: %w", err)
	}
	return &doc, nil
}

func (r *mongoPollRepository) findByOwner(ctx context.Context, ownerID primitive.ObjectID) ([]Poll, error) {
	opts := options.Find().SetSort(bson.D{{Key: "created_at", Value: -1}}).SetLimit(100)
	cursor, err := r.col.Find(ctx, bson.M{"owner_id": ownerID}, opts)
	if err != nil {
		return nil, fmt.Errorf("list polls: %w", err)
	}
	defer cursor.Close(ctx)
	var docs []Poll
	if err := cursor.All(ctx, &docs); err != nil {
		return nil, fmt.Errorf("decode polls: %w", err)
	}
	return docs, nil
}

func (r *mongoPollRepository) insert(ctx context.Context, doc *Poll) error {
	_, err := r.col.InsertOne(ctx, doc)
	if err != nil {
		return fmt.Errorf("insert poll: %w", err)
	}
	return nil
}

func (r *mongoPollRepository) update(ctx context.Context, id, ownerID primitive.ObjectID, update bson.M) (int64, error) {
	res, err := r.col.UpdateOne(ctx, bson.M{"_id": id, "owner_id": ownerID}, update)
	if err != nil {
		return 0, fmt.Errorf("update poll: %w", err)
	}
	return res.MatchedCount, nil
}

func (r *mongoPollRepository) incVersion(ctx context.Context, id primitive.ObjectID) (int64, error) {
	var doc Poll
	err := r.col.FindOneAndUpdate(ctx,
		bson.M{"_id": id},
		bson.M{"$inc": bson.M{"version": 1}},
		options.FindOneAndUpdate().SetReturnDocument(options.After),
	).Decode(&doc)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return 0, ErrPollNotFound
		}
		return 0, fmt.Errorf("bump poll version: %w", err)
	}
	return doc.Version, nil
}

func (r *mongoPollRepository) delete(ctx context.Context, id, ownerID primitive.ObjectID) (bool, error) {
	res, err := r.col.DeleteOne(ctx, bson.M{"_id": id, "owner_id": ownerID})
	if err != nil {
		return false, fmt.Errorf("delete poll: %w", err)
	}
	return res.DeletedCount > 0, nil
}

type mongoVoteRepository struct{ col *mongo.Collection }

func (r *mongoVoteRepository) countByPoll(ctx context.Context, pollID primitive.ObjectID) (int64, error) {
	return r.col.CountDocuments(ctx, bson.M{"poll_id": pollID})
}

func (r *mongoVoteRepository) countsByPoll(ctx context.Context, pollID primitive.ObjectID) (map[string]int64, int64, error) {
	pipeline := mongo.Pipeline{
		{{Key: "$match", Value: bson.M{"poll_id": pollID}}},
		{{Key: "$group", Value: bson.M{"_id": "$option_id", "count": bson.M{"$sum": 1}}}},
	}
	cursor, err := r.col.Aggregate(ctx, pipeline)
	if err != nil {
		return nil, 0, fmt.Errorf("aggregate vote counts: %w", err)
	}
	defer cursor.Close(ctx)
	var rows []struct {
		ID    string `bson:"_id"`
		Count int64  `bson:"count"`
	}
	if err := cursor.All(ctx, &rows); err != nil {
		return nil, 0, fmt.Errorf("decode vote counts: %w", err)
	}
	counts := make(map[string]int64, len(rows))
	var total int64
	for _, row := range rows {
		counts[row.ID] = row.Count
		total += row.Count
	}
	return counts, total, nil
}

func (r *mongoVoteRepository) choicesByPoll(ctx context.Context, pollID primitive.ObjectID) (map[string]string, error) {
	opts := options.Find().SetProjection(bson.M{"voter_key": 1, "option_id": 1, "_id": 0})
	cursor, err := r.col.Find(ctx, bson.M{"poll_id": pollID}, opts)
	if err != nil {
		return nil, fmt.Errorf("load voter choices: %w", err)
	}
	defer cursor.Close(ctx)
	var rows []struct {
		VoterKey string `bson:"voter_key"`
		OptionID string `bson:"option_id"`
	}
	if err := cursor.All(ctx, &rows); err != nil {
		return nil, fmt.Errorf("decode voter choices: %w", err)
	}
	choices := make(map[string]string, len(rows))
	for _, row := range rows {
		if row.VoterKey != "" {
			choices[row.VoterKey] = row.OptionID
		}
	}
	return choices, nil
}

func (r *mongoVoteRepository) findChoice(ctx context.Context, pollID primitive.ObjectID, voterKey string) (string, bool, error) {
	var record struct {
		OptionID string `bson:"option_id"`
	}
	err := r.col.FindOne(ctx, bson.M{"poll_id": pollID, "voter_key": voterKey}).Decode(&record)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return "", false, nil
		}
		return "", false, err
	}
	return record.OptionID, true, nil
}

func (r *mongoVoteRepository) deleteByPoll(ctx context.Context, pollID primitive.ObjectID) error {
	_, err := r.col.DeleteMany(ctx, bson.M{"poll_id": pollID})
	return err
}

// resultRepository abstracts the materialized poll_results read model.
type resultRepository interface {
	reset(ctx context.Context, pollID primitive.ObjectID, counts map[string]int64, version int64) error
	increment(ctx context.Context, pollID primitive.ObjectID, optionID string, version int64) error
	setVersion(ctx context.Context, pollID primitive.ObjectID, version int64) error
	get(ctx context.Context, pollID primitive.ObjectID) (*PollResult, bool, error)
	totals(ctx context.Context, pollIDs []primitive.ObjectID) (map[string]int64, error)
	delete(ctx context.Context, pollID primitive.ObjectID) error
}

type mongoResultRepository struct{ col *mongo.Collection }

func (r *mongoResultRepository) reset(ctx context.Context, pollID primitive.ObjectID, counts map[string]int64, version int64) error {
	var total int64
	for _, c := range counts {
		total += c
	}
	_, err := r.col.UpdateOne(ctx, bson.M{"_id": pollID}, bson.M{"$set": bson.M{
		"counts": counts, "total_votes": total, "version": version, "updated_at": time.Now().UTC(),
	}}, options.Update().SetUpsert(true))
	return err
}

func (r *mongoResultRepository) increment(ctx context.Context, pollID primitive.ObjectID, optionID string, version int64) error {
	_, err := r.col.UpdateOne(ctx, bson.M{"_id": pollID}, bson.M{
		"$inc": bson.M{"total_votes": 1, "counts." + optionID: 1},
		"$set": bson.M{"version": version, "updated_at": time.Now().UTC()},
	}, options.Update().SetUpsert(true))
	return err
}

func (r *mongoResultRepository) setVersion(ctx context.Context, pollID primitive.ObjectID, version int64) error {
	_, err := r.col.UpdateOne(ctx, bson.M{"_id": pollID}, bson.M{"$set": bson.M{
		"version": version, "updated_at": time.Now().UTC(),
	}})
	return err
}

func (r *mongoResultRepository) get(ctx context.Context, pollID primitive.ObjectID) (*PollResult, bool, error) {
	var res PollResult
	err := r.col.FindOne(ctx, bson.M{"_id": pollID}).Decode(&res)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, false, nil
		}
		return nil, false, err
	}
	return &res, true, nil
}

func (r *mongoResultRepository) totals(ctx context.Context, pollIDs []primitive.ObjectID) (map[string]int64, error) {
	out := make(map[string]int64, len(pollIDs))
	if len(pollIDs) == 0 {
		return out, nil
	}
	cursor, err := r.col.Find(ctx, bson.M{"_id": bson.M{"$in": pollIDs}}, options.Find().SetProjection(bson.M{"total_votes": 1}))
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)
	var rows []PollResult
	if err := cursor.All(ctx, &rows); err != nil {
		return nil, err
	}
	for _, row := range rows {
		out[row.ID.Hex()] = row.TotalVotes
	}
	return out, nil
}

func (r *mongoResultRepository) delete(ctx context.Context, pollID primitive.ObjectID) error {
	_, err := r.col.DeleteOne(ctx, bson.M{"_id": pollID})
	return err
}

// compile-time assertions
var (
	_ pollRepository   = (*mongoPollRepository)(nil)
	_ voteRepository   = (*mongoVoteRepository)(nil)
	_ resultRepository = (*mongoResultRepository)(nil)
)
