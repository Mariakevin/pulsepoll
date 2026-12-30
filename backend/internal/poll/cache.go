package poll

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/redis/go-redis/v9"
)

var ErrStaleHydrate = errors.New("stale hydration: lock superseded")

// All keys for a poll share the {pollID} hash tag so they co-locate on one
// Redis Cluster slot (single-node Redis ignores tags).
func countsKey(pollID string) string  { return "poll:{" + pollID + "}:counts" }
func choicesKey(pollID string) string { return "poll:{" + pollID + "}:choices" }
func votersKey(pollID string) string  { return "poll:{" + pollID + "}:voters" }
func readyKey(pollID string) string   { return "poll:{" + pollID + "}:ready" }
func versionKey(pollID string) string { return "poll:{" + pollID + "}:version" }
func lockKey(pollID string) string    { return "poll:{" + pollID + "}:lock" }

// anchorTTL returns cache retention anchored to the poll's lifecycle rather
// than sliding with every vote: expiry + 24h grace for expiring polls, or
// creation + 30d cap for open-ended polls (rebuilt from MongoDB afterwards).
func anchorTTL(p *Poll) time.Duration {
	end := p.CreatedAt.Add(30 * 24 * time.Hour)
	if p.ExpiresAt != nil {
		end = p.ExpiresAt.Add(24 * time.Hour)
	}
	d := time.Until(end)
	if d < time.Hour {
		d = time.Hour
	}
	return d
}

// atomicVoteScript updates Redis vote tracking, counts, version, and TTLs atomically.
// It refuses to double-increment if the voter key is already in the voters set.
// Return format:
//
//	{0} if cache is not hydrated (caller should re-hydrate from MongoDB)
//	{1, version, opt1, count1, opt2, count2, ...} on success
var atomicVoteScript = redis.NewScript(`
if redis.call("EXISTS", KEYS[1]) == 0 then
    return {0}
end
local added = redis.call("SADD", KEYS[3], ARGV[2])
if added == 1 then
    redis.call("HINCRBY", KEYS[2], ARGV[1], 1)
    redis.call("HSET", KEYS[5], ARGV[2], ARGV[1])
end
local ver = redis.call("INCR", KEYS[4])
local ttl = tonumber(ARGV[3])
redis.call("EXPIRE", KEYS[1], ttl)
redis.call("EXPIRE", KEYS[2], ttl)
redis.call("EXPIRE", KEYS[3], ttl)
redis.call("EXPIRE", KEYS[4], ttl)
redis.call("EXPIRE", KEYS[5], ttl)
local all = redis.call("HGETALL", KEYS[2])
local out = {1, ver}
for i = 1, #all do
    out[#out + 1] = all[i]
end
return out
`)

// seedVersionScript monotonically seeds the version counter to at least the
// hydrated vote total, but only while the caller still holds the hydrate lock.
var seedVersionScript = redis.NewScript(`
if redis.call("GET", KEYS[2]) ~= ARGV[2] then
    return -1
end
local cur = tonumber(redis.call("GET", KEYS[1]) or "0")
local want = tonumber(ARGV[1])
if want > cur then
    redis.call("SET", KEYS[1], want)
    cur = want
end
redis.call("EXPIRE", KEYS[1], ARGV[3])
return cur
`)

var releaseLockScript = redis.NewScript(`
if redis.call("GET", KEYS[1]) == ARGV[1] then
    return redis.call("DEL", KEYS[1])
end
return 0
`)

// Cache encapsulates all Redis operations for poll counts, voter deduplication, and versions.
type Cache struct {
	rdb *redis.Client
	ttl time.Duration
}

// NewCache creates a Redis-backed poll Cache.
func NewCache(rdb *redis.Client, ttl time.Duration) *Cache {
	return &Cache{
		rdb: rdb,
		ttl: ttl,
	}
}

// Client exposes the underlying Redis client for Pub/Sub publishing.
func (c *Cache) Client() *redis.Client {
	return c.rdb
}

// CountsSnapshot represents counts + monotonic version read from Redis (or MongoDB fallback).
type CountsSnapshot struct {
	Counts     map[string]int64
	TotalVotes int64
	Version    int64
}

// InitPoll initializes an empty newly created poll in Redis.
func (c *Cache) InitPoll(ctx context.Context, poll *Poll) error {
	id := poll.ID.Hex()
	pipe := c.rdb.TxPipeline()
	pipe.Del(ctx, countsKey(id), votersKey(id), choicesKey(id), readyKey(id), versionKey(id))
	fields := make(map[string]any, len(poll.Options))
	for _, opt := range poll.Options {
		fields[opt.ID] = 0
	}
	if len(fields) > 0 {
		pipe.HSet(ctx, countsKey(id), fields)
	}
	ttl := anchorTTL(poll)
	pipe.Set(ctx, versionKey(id), 0, ttl)
	pipe.Set(ctx, readyKey(id), "1", ttl)
	pipe.Expire(ctx, countsKey(id), ttl)
	_, err := pipe.Exec(ctx)
	return err
}

// ReadWarmSnapshot returns counts and version if the poll cache is already hydrated in Redis.
func (c *Cache) ReadWarmSnapshot(ctx context.Context, poll *Poll) (*CountsSnapshot, bool, error) {
	id := poll.ID.Hex()
	pipe := c.rdb.Pipeline()
	existsCmd := pipe.Exists(ctx, readyKey(id))
	countsCmd := pipe.HGetAll(ctx, countsKey(id))
	verCmd := pipe.Get(ctx, versionKey(id))
	_, err := pipe.Exec(ctx)
	if err != nil && err != redis.Nil {
		return nil, false, err
	}
	if existsCmd.Val() == 0 {
		return nil, false, nil
	}

	raw := countsCmd.Val()
	counts, total := normalizeCounts(poll.Options, raw)
	ver, _ := strconv.ParseInt(verCmd.Val(), 10, 64)
	return &CountsSnapshot{
		Counts:     counts,
		TotalVotes: total,
		Version:    ver,
	}, true, nil
}

// Hydrate writes authoritative counts, voter keys, and choices from MongoDB
// into Redis atomically (TxPipeline), fenced by the hydrate lock token: if the
// lock was superseded while this hydrator was reading MongoDB, the write is
// aborted instead of overwriting a newer snapshot.
func (c *Cache) Hydrate(ctx context.Context, poll *Poll, counts map[string]int64, voterKeys []string, choices map[string]string, lockToken string) (int64, error) {
	id := poll.ID.Hex()
	if lockToken != "" {
		got, err := c.rdb.Get(ctx, lockKey(id)).Result()
		if err != nil || got != lockToken {
			return 0, ErrStaleHydrate
		}
	}
	var total int64
	hashFields := make(map[string]any, len(poll.Options))
	for _, opt := range poll.Options {
		v := counts[opt.ID]
		hashFields[opt.ID] = v
		total += v
	}

	pipe := c.rdb.TxPipeline()
	pipe.Del(ctx, countsKey(id), votersKey(id), choicesKey(id))
	if len(hashFields) > 0 {
		pipe.HSet(ctx, countsKey(id), hashFields)
		pipe.Expire(ctx, countsKey(id), anchorTTL(poll))
	}
	for start := 0; start < len(voterKeys); start += 500 {
		end := start + 500
		if end > len(voterKeys) {
			end = len(voterKeys)
		}
		members := make([]any, 0, end-start)
		for _, vk := range voterKeys[start:end] {
			members = append(members, vk)
		}
		pipe.SAdd(ctx, votersKey(id), members...)
	}
	if len(voterKeys) > 0 {
		pipe.Expire(ctx, votersKey(id), anchorTTL(poll))
	}
	if len(choices) > 0 {
		fields := make(map[string]any, len(choices))
		for vk, optID := range choices {
			fields[vk] = optID
		}
		pipe.HSet(ctx, choicesKey(id), fields)
		pipe.Expire(ctx, choicesKey(id), anchorTTL(poll))
	}
	pipe.Set(ctx, readyKey(id), "1", anchorTTL(poll))
	if _, err := pipe.Exec(ctx); err != nil {
		return 0, err
	}
	want := total
	if poll.Version > want {
		want = poll.Version
	}
	ver, err := seedVersionScript.Run(ctx, c.rdb, []string{versionKey(id), lockKey(id)}, want, lockToken, int64(anchorTTL(poll).Seconds())).Int64()
	if err != nil {
		return 0, err
	}
	if ver < 0 {
		return 0, ErrStaleHydrate
	}
	return ver, nil
}

// AcquireHydrateLock takes a short-lived Redis lock to avoid stampeding MongoDB on cache miss.
func (c *Cache) AcquireHydrateLock(ctx context.Context, pollID string) (string, bool) {
	buf := make([]byte, 12)
	if _, err := rand.Read(buf); err != nil {
		return "", false
	}
	token := hex.EncodeToString(buf)
	ok, err := c.rdb.SetNX(ctx, lockKey(pollID), token, 5*time.Second).Result()
	if err != nil || !ok {
		return "", false
	}
	return token, true
}

// ReleaseHydrateLock releases the hydration lock only if this caller still owns it.
func (c *Cache) ReleaseHydrateLock(ctx context.Context, pollID, token string) {
	if token == "" {
		return
	}
	releaseCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
	defer cancel()
	_ = releaseLockScript.Run(releaseCtx, c.rdb, []string{lockKey(pollID)}, token).Err()
}

// HasVoter checks whether voterKey is in the warm Redis voters set.
// Returns (found, cacheWarm, error).
func (c *Cache) HasVoter(ctx context.Context, pollID, voterKey string) (bool, bool, error) {
	pipe := c.rdb.Pipeline()
	readyCmd := pipe.Exists(ctx, readyKey(pollID))
	memberCmd := pipe.SIsMember(ctx, votersKey(pollID), voterKey)
	if _, err := pipe.Exec(ctx); err != nil {
		return false, false, err
	}
	if readyCmd.Val() == 0 {
		return false, false, nil
	}
	return memberCmd.Val(), true, nil
}

// ApplyVoteAtomic increments the vote count and records the voter key atomically via Lua.
// Returns (snapshot, cacheWarm, error).
func (c *Cache) ApplyVoteAtomic(ctx context.Context, poll *Poll, voterKey, optionID string) (*CountsSnapshot, bool, error) {
	id := poll.ID.Hex()
	ttlSec := int64(anchorTTL(poll).Seconds())
	res, err := atomicVoteScript.Run(
		ctx,
		c.rdb,
		[]string{readyKey(id), countsKey(id), votersKey(id), versionKey(id), choicesKey(id)},
		optionID,
		voterKey,
		ttlSec,
	).Slice()
	if err != nil {
		return nil, false, err
	}
	if len(res) == 0 {
		return nil, false, fmt.Errorf("empty lua response")
	}

	status, _ := res[0].(int64)
	if status == 0 {
		return nil, false, nil
	}

	version, _ := res[1].(int64)
	raw := make(map[string]string, len(poll.Options))
	for i := 2; i+1 < len(res); i += 2 {
		k, ok1 := res[i].(string)
		v, ok2 := res[i+1].(string)
		if ok1 && ok2 {
			raw[k] = v
		}
	}

	counts, total := normalizeCounts(poll.Options, raw)
	return &CountsSnapshot{
		Counts:     counts,
		TotalVotes: total,
		Version:    version,
	}, true, nil
}

// GetVoteChoice returns the recorded option for a voter from the warm cache.
// Returns (optionID, found, cacheWarm, error).
func (c *Cache) GetVoteChoice(ctx context.Context, pollID, voterKey string) (string, bool, bool, error) {
	pipe := c.rdb.Pipeline()
	readyCmd := pipe.Exists(ctx, readyKey(pollID))
	choiceCmd := pipe.HGet(ctx, choicesKey(pollID), voterKey)
	if _, err := pipe.Exec(ctx); err != nil {
		return "", false, false, err
	}
	if readyCmd.Val() == 0 {
		return "", false, false, nil
	}
	optID := choiceCmd.Val()
	if optID == "" {
		return "", false, true, nil
	}
	return optID, true, true, nil
}

// Delete removes all cached Redis keys for a deleted poll.
func (c *Cache) Delete(ctx context.Context, pollID string) error {
	return c.rdb.Del(ctx, countsKey(pollID), votersKey(pollID), choicesKey(pollID), readyKey(pollID), versionKey(pollID), lockKey(pollID)).Err()
}

func normalizeCounts(options []Option, raw map[string]string) (map[string]int64, int64) {
	counts := make(map[string]int64, len(options))
	var total int64
	for _, opt := range options {
		val, _ := strconv.ParseInt(raw[opt.ID], 10, 64)
		if val < 0 {
			val = 0
		}
		counts[opt.ID] = val
		total += val
	}
	return counts, total
}
