package middleware

import (
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/pulsepoll/backend/internal/httpx"
	"github.com/redis/go-redis/v9"
)

// fixedWindowScript increments a Redis counter atomically and ensures it always has an expiry.
var fixedWindowScript = redis.NewScript(`
local current = redis.call("INCR", KEYS[1])
if current == 1 then
    redis.call("EXPIRE", KEYS[1], ARGV[1])
end
local ttl = redis.call("TTL", KEYS[1])
if ttl < 0 then
    redis.call("EXPIRE", KEYS[1], ARGV[1])
    ttl = tonumber(ARGV[1])
end
return {current, ttl}
`)

// RateLimiter enforces Redis-backed fixed-window rate limits.
type RateLimiter struct {
	redis   *redis.Client
	enabled bool
}

// NewRateLimiter creates a Redis-backed RateLimiter.
func NewRateLimiter(rdb *redis.Client, enabled bool) *RateLimiter {
	return &RateLimiter{
		redis:   rdb,
		enabled: enabled,
	}
}

// Limit returns Gin middleware limiting requests to maxRequests per window using keyFn.
// On transient Redis errors it fails open so rate limiting never causes a full outage.
func (rl *RateLimiter) Limit(bucket string, maxRequests int64, window time.Duration, keyFn func(*gin.Context) string) gin.HandlerFunc {
	windowSec := int64(window.Seconds())
	if windowSec < 1 {
		windowSec = 1
	}

	return func(c *gin.Context) {
		if !rl.enabled || rl.redis == nil {
			c.Next()
			return
		}

		identity := keyFn(c)
		if identity == "" {
			identity = c.ClientIP()
		}
		key := fmt.Sprintf("ratelimit:%s:%s", bucket, identity)

		res, err := fixedWindowScript.Run(c.Request.Context(), rl.redis, []string{key}, windowSec).Int64Slice()
		if err != nil || len(res) != 2 {
			slog.Warn("rate_limit_redis_error", "bucket", bucket, "err", err)
			c.Next()
			return
		}

		count, ttl := res[0], res[1]
		remaining := maxRequests - count
		if remaining < 0 {
			remaining = 0
		}
		c.Header("X-RateLimit-Remaining", strconv.FormatInt(remaining, 10))

		if count > maxRequests {
			if ttl < 1 {
				ttl = windowSec
			}
			c.Header("Retry-After", strconv.FormatInt(ttl, 10))
			httpx.JSONError(c, http.StatusTooManyRequests, "RATE_LIMITED", "Too many requests. Please slow down and try again.")
			c.Abort()
			return
		}

		c.Next()
	}
}
