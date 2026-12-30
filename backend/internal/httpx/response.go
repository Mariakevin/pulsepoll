package httpx

import "github.com/gin-gonic/gin"

// ErrorResponse is the standard JSON error payload returned by all endpoints.
type ErrorResponse struct {
	Error  string            `json:"error"`
	Code   string            `json:"code"`
	Fields map[string]string `json:"fields,omitempty"`
}

// JSONError writes a structured JSON error response.
func JSONError(c *gin.Context, status int, code, message string) {
	c.JSON(status, ErrorResponse{
		Error: message,
		Code:  code,
	})
}

// ValidationError writes a structured 400/422 validation error with per-field details.
func ValidationError(c *gin.Context, status int, message string, fields map[string]string) {
	c.JSON(status, ErrorResponse{
		Error:  message,
		Code:   "VALIDATION_ERROR",
		Fields: fields,
	})
}
