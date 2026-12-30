package middleware

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

// BodyLimit caps incoming request body size to protect memory and mitigate abusive payloads.
func BodyLimit(maxBytes int64) gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.Request.Body != nil {
			c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxBytes)
		}
		c.Next()
	}
}
