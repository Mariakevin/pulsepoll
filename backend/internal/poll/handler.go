package poll

import (
	"errors"
	"log/slog"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/pulsepoll/backend/internal/auth"
	"github.com/pulsepoll/backend/internal/httpx"
)

// Handler exposes HTTP endpoints for poll management and public viewing.
type Handler struct {
	service    *Service
	voterKeyFn func(c *gin.Context) string
	altKeyFn   func(c *gin.Context) string
}

// NewHandler creates a poll Handler.
func NewHandler(service *Service, voterKeyFn func(c *gin.Context) string, altKeyFn func(c *gin.Context) string) *Handler {
	return &Handler{
		service:    service,
		voterKeyFn: voterKeyFn,
		altKeyFn:   altKeyFn,
	}
}

// ListMine handles GET /api/polls.
func (h *Handler) ListMine(c *gin.Context) {
	userID := auth.CurrentUserID(c)
	polls, err := h.service.ListByOwner(c.Request.Context(), userID)
	if err != nil {
		slog.Error("list_polls_failed", "user_id", userID, "err", err)
		httpx.JSONError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not load your polls.")
		return
	}
	c.JSON(http.StatusOK, gin.H{"polls": polls})
}

// Create handles POST /api/polls.
func (h *Handler) Create(c *gin.Context) {
	var req CreatePollRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		httpx.JSONError(c, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON request body.")
		return
	}

	poll, err := h.service.Create(c.Request.Context(), auth.CurrentUserID(c), req)
	if err != nil {
		var valErr *FieldValidationError
		if errors.As(err, &valErr) {
			httpx.ValidationError(c, http.StatusUnprocessableEntity, "Please review the poll fields.", valErr.Fields)
			return
		}
		slog.Error("create_poll_failed", "err", err)
		httpx.JSONError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not create poll.")
		return
	}

	c.JSON(http.StatusCreated, gin.H{"poll": poll})
}

// GetByID handles GET /api/polls/:id.
func (h *Handler) GetByID(c *gin.Context) {
	userID := auth.CurrentUserID(c)
	voterKey := ""
	if h.voterKeyFn != nil {
		voterKey = h.voterKeyFn(c)
	}
	altVoterKey := ""
	if h.altKeyFn != nil {
		altVoterKey = h.altKeyFn(c)
	}

	poll, err := h.service.GetByID(c.Request.Context(), c.Param("id"), userID, voterKey, altVoterKey)
	if err != nil {
		handlePollError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{"poll": poll})
}

// Update handles PATCH /api/polls/:id.
func (h *Handler) Update(c *gin.Context) {
	var req UpdatePollRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		httpx.JSONError(c, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON request body.")
		return
	}

	poll, err := h.service.Update(c.Request.Context(), c.Param("id"), auth.CurrentUserID(c), req)
	if err != nil {
		handlePollError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{"poll": poll})
}

// Close handles POST /api/polls/:id/close.
func (h *Handler) Close(c *gin.Context) {
	poll, err := h.service.Close(c.Request.Context(), c.Param("id"), auth.CurrentUserID(c))
	if err != nil {
		handlePollError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{"poll": poll})
}

// Delete handles DELETE /api/polls/:id.
func (h *Handler) Delete(c *gin.Context) {
	if err := h.service.Delete(c.Request.Context(), c.Param("id"), auth.CurrentUserID(c)); err != nil {
		handlePollError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func handlePollError(c *gin.Context, err error) {
	var valErr *FieldValidationError
	switch {
	case errors.As(err, &valErr):
		httpx.ValidationError(c, http.StatusUnprocessableEntity, "Please review the poll fields.", valErr.Fields)
	case errors.Is(err, ErrInvalidPollID):
		httpx.JSONError(c, http.StatusBadRequest, "INVALID_POLL_ID", "Poll ID is invalid.")
	case errors.Is(err, ErrPollNotFound):
		httpx.JSONError(c, http.StatusNotFound, "POLL_NOT_FOUND", "Poll not found.")
	case errors.Is(err, ErrForbidden):
		httpx.JSONError(c, http.StatusForbidden, "FORBIDDEN", err.Error())
	case errors.Is(err, ErrOptionsLockedByVote):
		httpx.JSONError(c, http.StatusConflict, "OPTIONS_LOCKED", err.Error())
	case errors.Is(err, ErrInvalidTransition):
		httpx.JSONError(c, http.StatusBadRequest, "INVALID_STATUS", err.Error())
	default:
		slog.Error("poll_handler_failed", "err", err)
		httpx.JSONError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "An unexpected error occurred.")
	}
}
