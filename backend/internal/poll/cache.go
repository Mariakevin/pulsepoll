package poll

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"strconv"
	"time"

	"github.com/redis/go-redis/v9"
)

func countsKey(pollID string) string  { return "poll:" + pollID + ":counts" }
func votersKey(pollID string) string  { return "poll:" + pollID + ":voters" }
func readyKey(pollID string) string   { return "poll:" + pollID + ":ready" }
func versionKey(pollID string) string { return "poll:" + pollID + ":version" }
func lockKey(pollID string) string    { return "poll:" + pollID + ":lock" }

// atomicVoteScript updates Redis vote tracking, counts, version, and TTLs atomically.
// It refuses to double-increment if the voter key is already in the voters set.
// Return format:
//   {0} if cache is not hydrated (caller should re-hydrate from MongoDB)
//   {1, version, opt1, count1, opt2, count2, ...} on success
var atomicVoteScript = redis.NewScript(`
if redis.call("EXISTS", KEYS[1]) == 0 then
    return {0}
end
local added = redis.call("SADD", KEYS[3], ARGV[2])
if added == 1 then
    redis.call("HINCRBY", KEYS[2], ARGV[1], 1)
end
local ver = redis.call("INCR", KEYS[4])
local ttl = tonumber(ARGV[3])
redis.call("EXPIRE", KEYS[1], ttl)
redis.call("EXPIRE", KEYS[2], ttl)
redis.call("EXPIRE", KEYS[3], ttl)
redis.call("EXPIRE", KEYS[4], ttl)
local all = redis.call("HGETALL", KEYS[2])
local out = {1, ver}
for i = 1, #all do
    out[#out + 1] = all[i]
end
return out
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
	pipe := c.rdb.Pipeline()
	pipe.Del(ctx, countsKey(id), votersKey(id), readyKey(id), versionKey(id))
	fields := make(map[string]any, len(poll.Options))
	for _, opt := range poll.Options {
		fields[opt.ID] = 0
	}
	if len(fields) > 0 {
		pipe.HSet(ctx, countsKey(id), fields)
	}
	pipe.Set(ctx, versionKey(id), 0, c.ttl)
	pipe.Set(ctx, readyKey(id), "1", c.ttl)
	pipe.Expire(ctx, countsKey(id), c.ttl)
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

// Hydrate writes authoritative counts and voter keys from MongoDB into Redis under a short lock.
func (c *Cache) Hydrate(ctx context.Context, poll *Poll, counts map[string]int64, voterKeys []string) (int64, error) {
	id := poll.ID.Hex()
	var total int64
	hashFields := make(map[string]any, len(poll.Options))
	for _, opt := range poll.Options {
		v := counts[opt.ID]
		hashFields[opt.ID] = v
		total += v
	}

	pipe := c.rdb.Pipeline()
	pipe.Del(ctx, countsKey(id), votersKey(id))
	if len(hashFields) > 0 {
		pipe.HSet(ctx, countsKey(id), hashFields)
		pipe.Expire(ctx, countsKey(id), c.ttl)
	}
	if len(voterKeys) > 0 {
		members := make([]any, len(voterKeys))
		for i, vk := range voterKeys {
			members[i] = vk
		}
		pipe.SAdd(ctx, votersKey(id), members...)
		pipe.Expire(ctx, votersKey(id), c.ttl)
	}
	verCmd := pipe.Incr(ctx, versionKey(id))
	pipe.Expire(ctx, versionKey(id), c.ttl)
	pipe.Set(ctx, readyKey(id), "1", c.ttl)
	if _, err := pipe.Exec(ctx); err != nil {
		return 0, err
	}
	return verCmd.Val(), nil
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
	_ = releaseLockScript.Run(ctx, c.rdb, []string{lockKey(pollID)}, token).Err()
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
	ttlSec := int64(c.ttl.Seconds())
	res, err := atomicVoteScript.Run(
		ctx,
		c.rdb,
		[]string{readyKey(id), countsKey(id), votersKey(id), versionKey(id)},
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

// BumpVersion increments the poll's monotonic version counter for non-vote mutations.
func (c *Cache) BumpVersion(ctx context.Context, pollID string) int64 {
	ver, err := c.rdb.Incr(ctx, versionKey(pollID)).Result()
	if err != nil {
		return time.Now().UnixMilli()
	}
	_ = c.rdb.Expire(ctx, versionKey(pollID), c.ttl).Err()
	return ver
}

// Delete removes all cached Redis keys for a deleted poll.
func (c *Cache) Delete(ctx context.Context, pollID string) error {
	return c.rdb.Del(ctx, countsKey(pollID), votersKey(pollID), readyKey(pollID), versionKey(pollID), lockKey(pollID)).Err()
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
