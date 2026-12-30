package vote

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/pulsepoll/backend/internal/auth"
)

const (
	// VoterCookieName stores the HMAC-signed anonymous voter identity.
	VoterCookieName = "pulsepoll_voter"
	// VoterHeaderName carries the same HMAC-signed token as a fallback when cross-site cookies are blocked.
	VoterHeaderName = "X-Voter-Token"
	voterCookieTTL  = 30 * 24 * 60 * 60 // 30 days, matches signed token expiry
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

// DeriveKey maps a raw voter identity to its per-poll storage key:
// HMAC-SHA256(secret, pollID + "|" + rawKey). Stored voter keys are therefore
// unlinkable across polls and do not reveal the underlying user/anon identity
// in MongoDB or Redis at rest. Callers pass the raw identity; services derive
// exactly once at their boundary (CastVote / HasVoted / lookupVoteChoice).
func (v *VoterIdentity) DeriveKey(pollID, rawKey string) string {
	if rawKey == "" {
		return ""
	}
	mac := hmac.New(sha256.New, v.secret)
	mac.Write([]byte(pollID + "|" + rawKey))
	return "vk:" + hex.EncodeToString(mac.Sum(nil))
}

// PeekKey returns the stable voter key if already identifiable, or empty string.
// Does not set a cookie on read-only endpoints.
func (v *VoterIdentity) PeekKey(c *gin.Context) string {
	if uid := auth.CurrentUserID(c); uid != "" {
		return "user:" + uid
	}
	if id, _, ok := v.readSignedIdentity(c); ok {
		return "anon:" + id
	}
	return ""
}

// EnsureKey returns the voter key and (for anonymous voters) the HMAC-signed token.
// It sets the HttpOnly signed cookie and exposes the signed token as a fallback for
// cross-site deployments where third-party cookies may be blocked by browsers.
func (v *VoterIdentity) EnsureKey(c *gin.Context) (string, string, error) {
	if uid := auth.CurrentUserID(c); uid != "" {
		return "user:" + uid, "", nil
	}
	if id, signed, ok := v.readSignedIdentity(c); ok {
		c.Header(VoterHeaderName, signed)
		return "anon:" + id, signed, nil
	}

	raw := make([]byte, 16)
	if _, err := rand.Read(raw); err != nil {
		return "", "", err
	}
	id := hex.EncodeToString(raw)
	signed := v.issueSigned(id)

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
	c.Header(VoterHeaderName, signed)

	return "anon:" + id, signed, nil
}

func (v *VoterIdentity) readSignedIdentity(c *gin.Context) (string, string, bool) {
	if raw, err := c.Cookie(VoterCookieName); err == nil && raw != "" {
		if id, ok := v.verifySigned(raw); ok {
			return id, raw, true
		}
	}
	if raw := strings.TrimSpace(c.GetHeader(VoterHeaderName)); raw != "" {
		if id, ok := v.verifySigned(raw); ok {
			return id, raw, true
		}
	}
	return "", "", false
}

func (v *VoterIdentity) issueSigned(id string) string {
	payload := id + "." + strconv.FormatInt(time.Now().Add(30*24*time.Hour).Unix(), 10)
	return payload + "." + v.sign(payload)
}

func (v *VoterIdentity) verifySigned(raw string) (string, bool) {
	parts := strings.Split(raw, ".")
	if len(parts) != 3 || len(parts[0]) != 32 || parts[1] == "" || parts[2] == "" {
		return "", false
	}
	id, expStr, sig := parts[0], parts[1], parts[2]
	exp, err := strconv.ParseInt(expStr, 10, 64)
	if err != nil || time.Now().Unix() > exp {
		return "", false
	}
	expected := v.sign(id + "." + expStr)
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
