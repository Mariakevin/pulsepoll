package auth

import (
	"errors"
	"log/slog"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/pulsepoll/backend/internal/httpx"
)

// Handler exposes HTTP endpoints for authentication.
type Handler struct {
	service *Service
	tokens  *TokenManager
}

// NewHandler creates an auth Handler.
func NewHandler(service *Service, tokens *TokenManager) *Handler {
	return &Handler{
		service: service,
		tokens:  tokens,
	}
}

// Signup handles POST /api/auth/signup.
func (h *Handler) Signup(c *gin.Context) {
	var req SignupRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		httpx.JSONError(c, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON request body.")
		return
	}

	user, err := h.service.Signup(c.Request.Context(), req)
	if err != nil {
		var valErr *FieldValidationError
		switch {
		case errors.As(err, &valErr):
			httpx.ValidationError(c, http.StatusUnprocessableEntity, "Please fix the highlighted fields.", valErr.Fields)
		case errors.Is(err, ErrEmailTaken):
			httpx.JSONError(c, http.StatusConflict, "EMAIL_TAKEN", err.Error())
		default:
			slog.Error("signup_failed", "err", err)
			httpx.JSONError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not create account.")
		}
		return
	}

	token, err := h.tokens.Issue(user.ID.Hex(), user.Email)
	if err != nil {
		slog.Error("issue_token_failed", "err", err)
		httpx.JSONError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Account created, please log in.")
		return
	}

	h.tokens.SetCookie(c, token)
	c.JSON(http.StatusCreated, gin.H{"user": user.ToResponse(), "token": token})
}

// Login handles POST /api/auth/login.
func (h *Handler) Login(c *gin.Context) {
	var req LoginRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		httpx.JSONError(c, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON request body.")
		return
	}

	user, err := h.service.Login(c.Request.Context(), req)
	if err != nil {
		var valErr *FieldValidationError
		switch {
		case errors.As(err, &valErr):
			httpx.ValidationError(c, http.StatusUnprocessableEntity, "Please enter your email and password.", valErr.Fields)
		case errors.Is(err, ErrInvalidCredentials):
			httpx.JSONError(c, http.StatusUnauthorized, "INVALID_CREDENTIALS", err.Error())
		default:
			slog.Error("login_failed", "err", err)
			httpx.JSONError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not log in.")
		}
		return
	}

	token, err := h.tokens.Issue(user.ID.Hex(), user.Email)
	if err != nil {
		slog.Error("issue_token_failed", "err", err)
		httpx.JSONError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not establish session.")
		return
	}

	h.tokens.SetCookie(c, token)
	c.JSON(http.StatusOK, gin.H{"user": user.ToResponse(), "token": token})
}

// Logout handles POST /api/auth/logout.
func (h *Handler) Logout(c *gin.Context) {
	h.tokens.ClearCookie(c)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// Me handles GET /api/auth/me.
func (h *Handler) Me(c *gin.Context) {
	userID := CurrentUserID(c)
	if userID == "" {
		httpx.JSONError(c, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required.")
		return
	}

	user, err := h.service.GetByID(c.Request.Context(), userID)
	if err != nil {
		if errors.Is(err, ErrUserNotFound) {
			h.tokens.ClearCookie(c)
			httpx.JSONError(c, http.StatusUnauthorized, "UNAUTHORIZED", "Session is no longer valid.")
			return
		}
		slog.Error("get_me_failed", "err", err)
		httpx.JSONError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not fetch account.")
		return
	}

	c.JSON(http.StatusOK, gin.H{"user": user.ToResponse()})
}
