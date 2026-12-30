package auth

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/pulsepoll/backend/internal/httpx"
)

func extractToken(c *gin.Context) string {
	if cookie, err := c.Cookie(AuthCookieName); err == nil && cookie != "" {
		return cookie
	}
	authHeader := strings.TrimSpace(c.GetHeader("Authorization"))
	if strings.HasPrefix(strings.ToLower(authHeader), "bearer ") {
		return strings.TrimSpace(authHeader[7:])
	}
	return ""
}

// RequireAuth rejects unauthenticated requests with 401.
func RequireAuth(tm *TokenManager) gin.HandlerFunc {
	return func(c *gin.Context) {
		claims, err := tm.Verify(extractToken(c))
		if err != nil {
			httpx.JSONError(c, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required. Please log in.")
			c.Abort()
			return
		}
		c.Set(ContextUserIDKey, claims.Subject)
		c.Set(ContextUserEmailKey, claims.Email)
		c.Next()
	}
}

// OptionalAuth attaches user identity to Gin context when a valid token is present,
// without rejecting anonymous visitors.
func OptionalAuth(tm *TokenManager) gin.HandlerFunc {
	return func(c *gin.Context) {
		if claims, err := tm.Verify(extractToken(c)); err == nil {
			c.Set(ContextUserIDKey, claims.Subject)
			c.Set(ContextUserEmailKey, claims.Email)
		}
		c.Next()
	}
}

// CurrentUserID returns the authenticated user's hex ObjectID, or empty string if anonymous.
func CurrentUserID(c *gin.Context) string {
	if val, ok := c.Get(ContextUserIDKey); ok {
		if s, ok := val.(string); ok {
			return s
		}
	}
	return ""
}
