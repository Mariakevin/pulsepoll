package vote

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestVoterIdentityCookieAndHeaderFallback(t *testing.T) {
	gin.SetMode(gin.TestMode)
	vi := NewVoterIdentity("test-voter-secret-at-least-32-bytes", false, "lax", "")

	// 1. Fresh request generates a valid HMAC-signed token in both cookie and header.
	w1 := httptest.NewRecorder()
	c1, _ := gin.CreateTestContext(w1)
	c1.Request = httptest.NewRequest(http.MethodPost, "/api/polls/x/vote", nil)

	key1, token1, err := vi.EnsureKey(c1)
	if err != nil {
		t.Fatalf("EnsureKey failed: %v", err)
	}
	if key1 == "" || token1 == "" {
		t.Fatalf("expected non-empty key and signed token, got key=%q token=%q", key1, token1)
	}

	// 2. Subsequent request carrying ONLY X-Voter-Token header (no cookie) resolves the same voter key.
	w2 := httptest.NewRecorder()
	c2, _ := gin.CreateTestContext(w2)
	c2.Request = httptest.NewRequest(http.MethodPost, "/api/polls/x/vote", nil)
	c2.Request.Header.Set(VoterHeaderName, token1)

	if peeked := vi.PeekKey(c2); peeked != key1 {
		t.Fatalf("expected PeekKey=%q from header fallback, got %q", key1, peeked)
	}
	key2, token2, err := vi.EnsureKey(c2)
	if err != nil || key2 != key1 || token2 != token1 {
		t.Fatalf("expected header fallback to preserve key=%q, got key=%q token=%q err=%v", key1, key2, token2, err)
	}

	// 3. Tampered X-Voter-Token header is rejected and generates a brand-new identity.
	w3 := httptest.NewRecorder()
	c3, _ := gin.CreateTestContext(w3)
	c3.Request = httptest.NewRequest(http.MethodPost, "/api/polls/x/vote", nil)
	c3.Request.Header.Set(VoterHeaderName, token1+"tampered")

	if peeked := vi.PeekKey(c3); peeked != "" {
		t.Fatalf("expected tampered header to be ignored by PeekKey, got %q", peeked)
	}
	key3, _, err := vi.EnsureKey(c3)
	if err != nil || key3 == key1 {
		t.Fatalf("expected tampered header to generate a new identity, got key=%q err=%v", key3, err)
	}
}
