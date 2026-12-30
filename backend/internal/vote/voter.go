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
	"github.com/redis/go-redis/v9"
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
	// links optionally stores anon->user linkages (Redis) recorded when a
	// browser that voted anonymously (or then logged in) authenticates, so a
	// later vote under the other identity can be detected as a duplicate.
	links *redis.Client
}

// SetLinkStore enables anon->user linkage persistence (call once at startup).
func (v *VoterIdentity) SetLinkStore(rdb *redis.Client) { v.links = rdb }

func voterLinkKey(anonID string) string { return "voterlink:anon:" + anonID }

// PeekAnonKey returns the raw anonymous identity ("anon:<id>") from cookie or
// header if present, regardless of login state. Empty if none/invalid.
func (v *VoterIdentity) PeekAnonKey(c *gin.Context) string {
	if id, _, ok := v.readSignedIdentity(c); ok {
		return "anon:" + id
	}
	return ""
}

// AlternateKey resolves the *other* identity for this browser without
// minting anything: when logged in, the anonymous cookie identity; when
// anonymous, the user identity linked at vote/login time (if any). Used by
// read paths so has-voted state survives login/logout switches.
func (v *VoterIdentity) AlternateKey(c *gin.Context) string {
	if auth.CurrentUserID(c) != "" {
		return v.PeekAnonKey(c)
	}
	return v.LinkedUserKey(c)
}

// LinkedUserKey returns the user identity ("user:<uid>") previously linked
// to this browser's anonymous identity, or "" if none recorded.
func (v *VoterIdentity) LinkedUserKey(c *gin.Context) string {
	if v.links == nil {
		return ""
	}
	id, _, ok := v.readSignedIdentity(c)
	if !ok {
		return ""
	}
	val, err := v.links.Get(c.Request.Context(), voterLinkKey(id)).Result()
	if err != nil {
		return ""
	}
	return val
}

// RecordLink persists anon->user linkage for this browser (best effort).
// anonKey is the "anon:<id>" identity resolved for this request (it may have
// just been minted on the response, so it cannot always be re-read from the
// request cookie).
func (v *VoterIdentity) RecordLink(c *gin.Context, userID, anonKey string) {
	if v.links == nil || userID == "" || anonKey == "" {
		return
	}
	id := strings.TrimPrefix(anonKey, "anon:")
	if id == "" || id == anonKey {
		return
	}
	_ = v.links.Set(c.Request.Context(), voterLinkKey(id), "user:"+userID, 30*24*time.Hour).Err()
}

// EnsureAnonCookie returns the browser's anonymous identity, minting and
// setting the signed cookie first if absent/invalid.
func (v *VoterIdentity) EnsureAnonCookie(c *gin.Context) string {
	if id, _, ok := v.readSignedIdentity(c); ok {
		return "anon:" + id
	}
	key, _, err := v.mintAnon(c)
	if err != nil {
		return ""
	}
	return key
}

func (v *VoterIdentity) mintAnon(c *gin.Context) (key string, signed string, err error) {
	raw := make([]byte, 16)
	if _, err := rand.Read(raw); err != nil {
		return "", "", err
	}
	id := hex.EncodeToString(raw)
	signed = v.issueSigned(id)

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
		// Anchor an anonymous cookie for this browser so identity-switch
		// duplicate detection (RecordLink) can link anon <-> user votes.
		_ = v.EnsureAnonCookie(c)
		return "user:" + uid, "", nil
	}
	if id, signed, ok := v.readSignedIdentity(c); ok {
		c.Header(VoterHeaderName, signed)
		return "anon:" + id, signed, nil
	}
	return v.mintAnon(c)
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
