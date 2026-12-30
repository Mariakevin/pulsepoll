package vote

import (
	"errors"
	"log/slog"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/pulsepoll/backend/internal/auth"
	"github.com/pulsepoll/backend/internal/httpx"
	"github.com/pulsepoll/backend/internal/poll"
)

// Handler exposes POST /api/polls/:id/vote.
type Handler struct {
	service     *Service
	voters      *VoterIdentity
	requireAuth bool
}

// NewHandler creates a vote Handler.
func NewHandler(service *Service, voters *VoterIdentity, requireAuth bool) *Handler {
	return &Handler{
		service:     service,
		voters:      voters,
		requireAuth: requireAuth,
	}
}

// Vote handles POST /api/polls/:id/vote.
func (h *Handler) Vote(c *gin.Context) {
	var req VoteRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		httpx.JSONError(c, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON request body.")
		return
	}

	userID := auth.CurrentUserID(c)
	if h.requireAuth && userID == "" {
		httpx.JSONError(c, http.StatusUnauthorized, "AUTH_REQUIRED", "Please log in to vote on this poll.")
		return
	}

	voterKey, signedToken, err := h.voters.EnsureKey(c)
	if err != nil {
		slog.Error("ensure_voter_key_failed", "err", err)
		httpx.JSONError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not verify voter session.")
		return
	}

	// Resolve the alternate identity for duplicate detection across
	// login/logout switches within the same browser.
	altVoterKey := ""
	if userID != "" {
		altVoterKey = h.voters.PeekAnonKey(c)
		if altVoterKey == "" {
			altVoterKey = h.voters.EnsureAnonCookie(c)
		}
		h.voters.RecordLink(c, userID, altVoterKey)
	} else if linked := h.voters.LinkedUserKey(c); linked != "" {
		altVoterKey = linked
	}

	resp, err := h.service.CastVote(c.Request.Context(), c.Param("id"), req.OptionID, userID, voterKey, altVoterKey)
	if err != nil {
		switch {
		case errors.Is(err, ErrOptionRequired):
			httpx.ValidationError(c, http.StatusUnprocessableEntity, err.Error(), map[string]string{"option_id": err.Error()})
		case errors.Is(err, ErrInvalidOption):
			httpx.ValidationError(c, http.StatusBadRequest, err.Error(), map[string]string{"option_id": err.Error()})
		case errors.Is(err, poll.ErrInvalidPollID):
			httpx.JSONError(c, http.StatusBadRequest, "INVALID_POLL_ID", "Poll ID is invalid.")
		case errors.Is(err, poll.ErrPollNotFound):
			httpx.JSONError(c, http.StatusNotFound, "POLL_NOT_FOUND", "Poll not found.")
		case errors.Is(err, ErrPollDraft):
			httpx.JSONError(c, http.StatusConflict, "POLL_DRAFT", err.Error())
		case errors.Is(err, ErrPollNotOpen):
			httpx.JSONError(c, http.StatusConflict, "POLL_CLOSED", err.Error())
		case errors.Is(err, ErrAlreadyVoted):
			httpx.JSONError(c, http.StatusConflict, "ALREADY_VOTED", err.Error())
		default:
			slog.Error("cast_vote_failed", "poll_id", c.Param("id"), "err", err)
			httpx.JSONError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not record your vote.")
		}
		return
	}

	payload := gin.H{"poll": resp}
	if signedToken != "" {
		payload["voter_token"] = signedToken
	}
	c.JSON(http.StatusOK, payload)
}
