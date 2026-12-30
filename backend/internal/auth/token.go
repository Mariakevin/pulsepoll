package auth

import (
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
)

const (
	// AuthCookieName is the HttpOnly cookie carrying the signed session JWT.
	AuthCookieName = "pulsepoll_auth"
	// ContextUserIDKey stores the authenticated user's hex ObjectID in Gin context.
	ContextUserIDKey = "auth_user_id"
	// ContextUserEmailKey stores the authenticated user's email in Gin context.
	ContextUserEmailKey = "auth_user_email"
)

var ErrInvalidToken = errors.New("invalid or expired token")

// Claims holds the JWT claims issued by PulsePoll.
type Claims struct {
	Email string `json:"email"`
	jwt.RegisteredClaims
}

// TokenManager issues and verifies HS256 JWT tokens and manages auth cookies.
type TokenManager struct {
	secret   []byte
	ttl      time.Duration
	secure   bool
	sameSite http.SameSite
	domain   string
}

// NewTokenManager constructs a TokenManager with cookie attributes matching the environment.
func NewTokenManager(secret string, ttl time.Duration, secure bool, sameSite, domain string) *TokenManager {
	ss := http.SameSiteLaxMode
	switch sameSite {
	case "strict":
		ss = http.SameSiteStrictMode
	case "none":
		ss = http.SameSiteNoneMode
	}

	return &TokenManager{
		secret:   []byte(secret),
		ttl:      ttl,
		secure:   secure,
		sameSite: ss,
		domain:   domain,
	}
}

// Issue creates a signed HS256 JWT for the given user.
func (tm *TokenManager) Issue(userID, email string) (string, error) {
	now := time.Now().UTC()
	claims := Claims{
		Email: email,
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   userID,
			Issuer:    "pulsepoll",
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(tm.ttl)),
		},
	}

	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	return token.SignedString(tm.secret)
}

// Verify parses and validates an HS256 JWT, returning its claims.
func (tm *TokenManager) Verify(tokenStr string) (*Claims, error) {
	if tokenStr == "" {
		return nil, ErrInvalidToken
	}

	token, err := jwt.ParseWithClaims(tokenStr, &Claims{}, func(t *jwt.Token) (any, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, fmt.Errorf("unexpected signing method: %v", t.Header["alg"])
		}
		return tm.secret, nil
	}, jwt.WithIssuer("pulsepoll"), jwt.WithExpirationRequired())
	if err != nil {
		return nil, ErrInvalidToken
	}

	claims, ok := token.Claims.(*Claims)
	if !ok || !token.Valid || claims.Subject == "" {
		return nil, ErrInvalidToken
	}
	return claims, nil
}

// SetCookie writes the HttpOnly signed JWT cookie onto the response.
func (tm *TokenManager) SetCookie(c *gin.Context, token string) {
	http.SetCookie(c.Writer, &http.Cookie{
		Name:     AuthCookieName,
		Value:    token,
		Path:     "/",
		Domain:   tm.domain,
		MaxAge:   int(tm.ttl.Seconds()),
		HttpOnly: true,
		Secure:   tm.secure,
		SameSite: tm.sameSite,
	})
}

// ClearCookie expires the auth cookie immediately.
func (tm *TokenManager) ClearCookie(c *gin.Context) {
	http.SetCookie(c.Writer, &http.Cookie{
		Name:     AuthCookieName,
		Value:    "",
		Path:     "/",
		Domain:   tm.domain,
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   tm.secure,
		SameSite: tm.sameSite,
	})
}
