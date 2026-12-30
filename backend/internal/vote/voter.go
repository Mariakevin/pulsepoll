package vote

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/pulsepoll/backend/internal/auth"
)

const (
	// VoterCookieName stores the HMAC-signed anonymous voter identity.
	VoterCookieName = "pulsepoll_voter"
	voterCookieTTL  = 365 * 24 * 60 * 60 // 1 year
)

// VoterIdentity signs and verifies anonymous voter cookies using HMAC-SHA256.
// Authenticated users are keyed by "user:<user_id>" so duplicate protection holds
// across devices; anonymous visitors are keyed by "anon:<signed_id>".
type VoterIdentity struct {
	secret   []byte
	secure   bool
	sameSite http.SameSite
	domain   string
}

// NewVoterIdentity constructs a VoterIdentity helper.
func NewVoterIdentity(secret string, secure bool, sameSite, domain string) *VoterIdentity {
	ss := http.SameSiteLaxMode
	switch sameSite {
	case "strict":
		ss = http.SameSiteStrictMode
	case "none":
		ss = http.SameSiteNoneMode
	}

	return &VoterIdentity{
		secret:   []byte(secret),
		secure:   secure,
		sameSite: ss,
		domain:   domain,
	}
}

// PeekKey returns the stable voter key if already identifiable, or empty string.
// Does not set a cookie on read-only endpoints.
func (v *VoterIdentity) PeekKey(c *gin.Context) string {
	if uid := auth.CurrentUserID(c); uid != "" {
		return "user:" + uid
	}
	if id, ok := v.readSignedCookie(c); ok {
		return "anon:" + id
	}
	return ""
}

// EnsureKey returns the voter key, creating and setting a signed anonymous voter
// cookie when the visitor is neither logged in nor carrying a valid cookie.
func (v *VoterIdentity) EnsureKey(c *gin.Context) (string, error) {
	if uid := auth.CurrentUserID(c); uid != "" {
		return "user:" + uid, nil
	}
	if id, ok := v.readSignedCookie(c); ok {
		return "anon:" + id, nil
	}

	raw := make([]byte, 16)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	id := hex.EncodeToString(raw)
	signed := id + "." + v.sign(id)

	http.SetCookie(c.Writer, &http.Cookie{
		Name:     VoterCookieName,
		Value:    signed,
		Path:     "/",
		Domain:   v.domain,
		MaxAge:   voterCookieTTL,
		HttpOnly: true,
		Secure:   v.secure,
		SameSite: v.sameSite,
	})

	return "anon:" + id, nil
}

func (v *VoterIdentity) readSignedCookie(c *gin.Context) (string, bool) {
	raw, err := c.Cookie(VoterCookieName)
	if err != nil || raw == "" {
		return "", false
	}
	parts := strings.Split(raw, ".")
	if len(parts) != 2 || len(parts[0]) != 32 || parts[1] == "" {
		return "", false
	}
	id, sig := parts[0], parts[1]
	expected := v.sign(id)
	if !hmac.Equal([]byte(sig), []byte(expected)) {
		return "", false
	}
	return id, true
}

func (v *VoterIdentity) sign(id string) string {
	mac := hmac.New(sha256.New, v.secret)
	mac.Write([]byte(id))
	return hex.EncodeToString(mac.Sum(nil))
}
