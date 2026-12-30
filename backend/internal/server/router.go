package server

import (
	"context"
	"log/slog"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/pulsepoll/backend/internal/auth"
	"github.com/pulsepoll/backend/internal/config"
	"github.com/pulsepoll/backend/internal/httpx"
	"github.com/pulsepoll/backend/internal/middleware"
	"github.com/pulsepoll/backend/internal/poll"
	"github.com/pulsepoll/backend/internal/realtime"
	"github.com/pulsepoll/backend/internal/storage"
	"github.com/pulsepoll/backend/internal/vote"
	"github.com/redis/go-redis/v9"
)

// Dependencies groups initialized infrastructure and domain components.
type Dependencies struct {
	Config    *config.Config
	Mongo     *storage.Mongo
	Redis     *redis.Client
	Hub       *realtime.Hub
	StartedAt time.Time
}

// NewRouter builds and returns the configured Gin engine.
func NewRouter(deps Dependencies) *gin.Engine {
	if deps.Config.IsProduction() {
		gin.SetMode(gin.ReleaseMode)
	}

	r := gin.New()
	if err := r.SetTrustedProxies(deps.Config.TrustedProxies); err != nil {
		slog.Warn("trusted_proxies_invalid", "err", err)
	}

	r.Use(gin.Recovery())
	r.Use(middleware.SecurityHeaders())
	r.Use(middleware.RequestLogger())
	r.Use(middleware.CORS(deps.Config.CORSOrigins))
	r.Use(middleware.OriginGuard(deps.Config.CORSOrigins))
	r.Use(middleware.BodyLimit(deps.Config.MaxBodyBytes))

	tokens := auth.NewTokenManager(
		deps.Config.JWTSecret,
		deps.Config.JWTTTL,
		deps.Config.CookieSecure,
		deps.Config.CookieSameSite,
		deps.Config.CookieDomain,
	)
	voters := vote.NewVoterIdentity(
		deps.Config.VoterSecret,
		deps.Config.CookieSecure,
		deps.Config.CookieSameSite,
		deps.Config.CookieDomain,
	)

	authSvc := auth.NewService(deps.Mongo.DB)
	authHandler := auth.NewHandler(authSvc, tokens)

	pollCache := poll.NewCache(deps.Redis, deps.Config.RedisPollTTL)
	pollSvc := poll.NewService(deps.Mongo.DB, pollCache, deps.Config.PublicAppURL, voters.DeriveKey)
	pollHandler := poll.NewHandler(pollSvc, voters.PeekKey, voters.AlternateKey)

	voteSvc := vote.NewService(deps.Mongo.DB, pollSvc, pollCache, voters)
	voters.SetLinkStore(deps.Redis)
	voteHandler := vote.NewHandler(voteSvc, voters, deps.Config.RequireAuthToVote)

	realtimeHandler := realtime.NewHandler(deps.Hub, pollSvc, auth.CurrentUserID, voters.PeekKey, voters.AlternateKey)

	limiter := middleware.NewRateLimiter(deps.Redis, deps.Config.RateLimitEnabled)
	ipKey := func(c *gin.Context) string { return c.ClientIP() }
	userKey := func(c *gin.Context) string {
		if uid := auth.CurrentUserID(c); uid != "" {
			return uid
		}
		return c.ClientIP()
	}
	voteKey := func(c *gin.Context) string {
		return c.ClientIP() + ":" + c.Param("id")
	}

	api := r.Group("/api")
	{
		api.GET("/health", func(c *gin.Context) {
			ctx, cancel := context.WithTimeout(c.Request.Context(), 3*time.Second)
			defer cancel()

			mongoStatus := "ok"
			redisStatus := "ok"
			healthy := true

			if err := deps.Mongo.Ping(ctx); err != nil {
				mongoStatus = "error"
				healthy = false
			}
			if err := deps.Redis.Ping(ctx).Err(); err != nil {
				redisStatus = "error"
				healthy = false
			}

			code := http.StatusOK
			status := "ok"
			if !healthy {
				code = http.StatusServiceUnavailable
				status = "degraded"
			}

			c.JSON(code, gin.H{
				"status":         status,
				"mongo":          mongoStatus,
				"redis":          redisStatus,
				"uptime_seconds": int64(time.Since(deps.StartedAt).Seconds()),
			})
		})

		authGroup := api.Group("/auth")
		{
			authGroup.POST("/signup", limiter.Limit("auth_signup", 15, time.Minute, ipKey), authHandler.Signup)
			authGroup.POST("/login", limiter.Limit("auth_login", 20, time.Minute, ipKey), authHandler.Login)
			authGroup.POST("/logout", authHandler.Logout)
			authGroup.GET("/me", auth.RequireAuth(tokens), authHandler.Me)
		}

		pollsGroup := api.Group("/polls")
		{
			// Protected poll management routes
			pollsGroup.GET("", auth.RequireAuth(tokens), limiter.Limit("poll_read", 60, time.Minute, userKey), pollHandler.ListMine)
			pollsGroup.POST("", auth.RequireAuth(tokens), limiter.Limit("poll_create", 20, time.Minute, userKey), pollHandler.Create)
			pollsGroup.PATCH("/:id", auth.RequireAuth(tokens), limiter.Limit("poll_update", 30, time.Minute, userKey), pollHandler.Update)
			pollsGroup.POST("/:id/close", auth.RequireAuth(tokens), limiter.Limit("poll_update", 30, time.Minute, userKey), pollHandler.Close)
			pollsGroup.DELETE("/:id", auth.RequireAuth(tokens), pollHandler.Delete)

			// Public poll viewing, voting, and realtime SSE routes (optional auth enriches owner/voter state)
			pollsGroup.GET("/:id", auth.OptionalAuth(tokens), limiter.Limit("poll_read", 180, time.Minute, ipKey), pollHandler.GetByID)
			pollsGroup.POST("/:id/vote", auth.OptionalAuth(tokens), limiter.Limit("poll_vote", 30, time.Minute, voteKey), voteHandler.Vote)
			pollsGroup.GET("/:id/events", auth.OptionalAuth(tokens), limiter.Limit("poll_events", 60, time.Minute, ipKey), realtimeHandler.StreamEvents)
		}
	}

	r.NoRoute(func(c *gin.Context) {
		httpx.JSONError(c, http.StatusNotFound, "NOT_FOUND", "Endpoint not found.")
	})

	return r
}
