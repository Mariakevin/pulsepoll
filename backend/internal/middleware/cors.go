package middleware

import (
	"net/http"
	"strings"
	"time"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	"github.com/pulsepoll/backend/internal/httpx"
)

// CORS returns a configured CORS middleware restricted to the provided origin allowlist.
func CORS(allowedOrigins []string) gin.HandlerFunc {
	cfg := cors.Config{
		AllowOrigins:     allowedOrigins,
		AllowMethods:     []string{"GET", "POST", "PATCH", "DELETE", "OPTIONS"},
		AllowHeaders:     []string{"Origin", "Content-Type", "Accept", "Authorization", "Cache-Control", "X-Voter-Token"},
		ExposeHeaders:    []string{"Content-Length", "X-RateLimit-Remaining", "Retry-After", "X-Voter-Token"},
		AllowCredentials: true,
		MaxAge:           12 * time.Hour,
	}
	return cors.New(cfg)
}

// OriginGuard provides lightweight CSRF protection for cookie-authenticated mutating endpoints.
// If an Origin header is present, it must match the configured allowlist.
func OriginGuard(allowedOrigins []string) gin.HandlerFunc {
	allowed := make(map[string]struct{}, len(allowedOrigins))
	for _, o := range allowedOrigins {
		allowed[strings.TrimRight(strings.ToLower(o), "/")] = struct{}{}
	}

	return func(c *gin.Context) {
		switch c.Request.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions:
			c.Next()
			return
		}

		origin := strings.TrimRight(strings.ToLower(strings.TrimSpace(c.GetHeader("Origin"))), "/")
		if origin == "" {
			// Non-browser clients (curl, server-to-server) or same-origin requests without Origin.
			c.Next()
			return
		}

		if _, ok := allowed[origin]; !ok {
			httpx.JSONError(c, http.StatusForbidden, "ORIGIN_NOT_ALLOWED", "Request origin is not permitted")
			c.Abort()
			return
		}
		c.Next()
	}
}

// SecurityHeaders applies baseline HTTP hardening headers to every response.
func SecurityHeaders() gin.HandlerFunc {
	return func(c *gin.Context) {
		h := c.Writer.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		c.Next()
	}
}
