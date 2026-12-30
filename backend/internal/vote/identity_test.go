package vote

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestDeriveKeyPerPoll(t *testing.T) {
	vi := NewVoterIdentity("test-voter-secret-at-least-32-bytes", false, "lax", "")

	a1 := vi.DeriveKey("pollA", "anon:abc123")
	a2 := vi.DeriveKey("pollA", "anon:abc123")
	if a1 == "" || a1 != a2 {
		t.Fatalf("derive must be deterministic and non-empty: %q vs %q", a1, a2)
	}
	if b := vi.DeriveKey("pollB", "anon:abc123"); b == a1 {
		t.Fatalf("derive must differ per poll, both were %q", a1)
	}
	if got := vi.DeriveKey("pollA", ""); got != "" {
		t.Fatalf("empty raw key must stay empty, got %q", got)
	}
	if strings.HasPrefix(a1, "anon:") || strings.Contains(a1, "abc123") {
		t.Fatalf("derived key must not reveal raw identity: %q", a1)
	}
}

func TestVoteHandlerRequireAuthRejectsAnonymous(t *testing.T) {
	gin.SetMode(gin.TestMode)
	h := &Handler{
		voters:      NewVoterIdentity("test-voter-secret-at-least-32-bytes", false, "lax", ""),
		requireAuth: true,
	}

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPost, "/api/polls/507f1f77bcf86cd799439011/vote", strings.NewReader(`{"option_id":"opt_1"}`))
	req.Header.Set("Content-Type", "application/json")
	c.Request = req
	c.Params = gin.Params{{Key: "id", Value: "507f1f77bcf86cd799439011"}}

	h.Vote(c)

	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for anonymous vote when requireAuth is on, got %d (body: %s)", w.Code, w.Body.String())
	}
}
