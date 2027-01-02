package server_test

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pulsepoll/backend/internal/config"
	"github.com/pulsepoll/backend/internal/poll"
	"github.com/pulsepoll/backend/internal/realtime"
	"github.com/pulsepoll/backend/internal/server"
	"github.com/pulsepoll/backend/internal/storage"
)

func setupIntegrationServer(t *testing.T) (*httptest.Server, *storage.Mongo, func()) {
	t.Helper()
	if os.Getenv("INTEGRATION_TESTS") != "1" {
		t.Skip("set INTEGRATION_TESTS=1 with MongoDB and Redis running")
	}

	mongoURI := os.Getenv("MONGO_URI")
	if mongoURI == "" {
		mongoURI = "mongodb://localhost:27017"
	}
	redisURL := os.Getenv("REDIS_URL")
	if redisURL == "" {
		redisURL = "redis://localhost:6379/1"
	}
	dbName := fmt.Sprintf("pulsepoll_test_%d", time.Now().UnixNano())

	ctx := context.Background()
	mongoClient, err := storage.NewMongo(ctx, mongoURI, dbName)
	if err != nil {
		t.Fatalf("NewMongo failed: %v", err)
	}
	redisClient, err := storage.NewRedis(ctx, redisURL)
	if err != nil {
		_ = mongoClient.Close(ctx)
		t.Fatalf("NewRedis failed: %v", err)
	}

	hub := realtime.NewHub(redisClient)
	cfg := &config.Config{
		Env:              "development",
		PublicAppURL:     "http://localhost:5173",
		CORSOrigins:      []string{"http://localhost:5173"},
		RedisPollTTL:     time.Hour,
		JWTSecret:        "integration-jwt-secret-key-at-least-32-bytes",
		VoterSecret:      "integration-voter-secret-key-at-least-32-bytes",
		JWTTTL:           time.Hour,
		CookieSecure:     false,
		CookieSameSite:   "lax",
		RateLimitEnabled: false,
		// Integration suite exercises the legacy anonymous-voter path.
		RequireAuthToVote: false,
		MaxBodyBytes:      1 << 20,
	}

	router := server.NewRouter(server.Dependencies{
		Config:    cfg,
		Mongo:     mongoClient,
		Redis:     redisClient,
		Hub:       hub,
		StartedAt: time.Now().UTC(),
	})
	ts := httptest.NewServer(router)

	cleanup := func() {
		ts.Close()
		hub.Close()
		_ = redisClient.FlushDB(context.Background()).Err()
		_ = redisClient.Close()
		_ = mongoClient.DB.Drop(context.Background())
		_ = mongoClient.Close(context.Background())
	}
	return ts, mongoClient, cleanup
}

func newJSONClient(t *testing.T) *http.Client {
	t.Helper()
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatalf("cookiejar.New: %v", err)
	}
	return &http.Client{Jar: jar, Timeout: 10 * time.Second}
}

func doJSON(t *testing.T, client *http.Client, method, url string, body any) (*http.Response, map[string]any) {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode body: %v", err)
		}
	}
	req, err := http.NewRequest(method, url, &buf)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := client.Do(req)
	if err != nil {
		t.Fatalf("request %s %s failed: %v", method, url, err)
	}
	defer resp.Body.Close()

	var out map[string]any
	_ = json.NewDecoder(resp.Body).Decode(&out)
	return resp, out
}

func TestEndToEndConcurrentVotesAndSSE(t *testing.T) {
	ts, _, cleanup := setupIntegrationServer(t)
	defer cleanup()

	owner := newJSONClient(t)
	otherUser := newJSONClient(t)

	// 1. Signup owner
	resp, _ := doJSON(t, owner, http.MethodPost, ts.URL+"/api/auth/signup", map[string]string{
		"name":     "Owner",
		"email":    "owner@example.com",
		"password": "password-1234",
	})
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("expected 201 on owner signup, got %d", resp.StatusCode)
	}

	// 2. Unauthenticated poll creation rejected
	anon := newJSONClient(t)
	resp, _ = doJSON(t, anon, http.MethodPost, ts.URL+"/api/polls", map[string]any{
		"question": "Should this fail?",
		"options":  []string{"Yes", "No"},
	})
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 on unauthenticated create, got %d", resp.StatusCode)
	}

	// 3. Create poll as owner
	resp, body := doJSON(t, owner, http.MethodPost, ts.URL+"/api/polls", map[string]any{
		"question": "Preferred realtime transport?",
		"options":  []string{"SSE", "WebSocket"},
	})
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("expected 201 on create poll, got %d: %v", resp.StatusCode, body)
	}
	pollObj := body["poll"].(map[string]any)
	pollID := pollObj["id"].(string)

	// 4. Another user cannot close or delete owner's poll
	resp, _ = doJSON(t, otherUser, http.MethodPost, ts.URL+"/api/auth/signup", map[string]string{
		"name":     "Other",
		"email":    "other@example.com",
		"password": "password-1234",
	})
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("expected 201 on other signup, got %d", resp.StatusCode)
	}
	resp, _ = doJSON(t, otherUser, http.MethodPost, ts.URL+"/api/polls/"+pollID+"/close", nil)
	if resp.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 closing another user's poll, got %d", resp.StatusCode)
	}

	// 5. Subscribe to SSE stream BEFORE voting
	sseCtx, cancelSSE := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancelSSE()
	sseReq, _ := http.NewRequestWithContext(sseCtx, http.MethodGet, ts.URL+"/api/polls/"+pollID+"/events", nil)
	sseResp, err := http.DefaultClient.Do(sseReq)
	if err != nil {
		t.Fatalf("SSE connect failed: %v", err)
	}
	defer sseResp.Body.Close()

	eventCh := make(chan realtime.Event, 64)
	go func() {
		scanner := bufio.NewScanner(sseResp.Body)
		for scanner.Scan() {
			line := scanner.Text()
			if strings.HasPrefix(line, "data: ") {
				var ev realtime.Event
				if err := json.Unmarshal([]byte(strings.TrimPrefix(line, "data: ")), &ev); err == nil {
					eventCh <- ev
				}
			}
		}
	}()

	// Wait for initial snapshot event
	select {
	case ev := <-eventCh:
		if ev.Type != realtime.EventSnapshot {
			t.Fatalf("expected initial snapshot event, got %s", ev.Type)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for initial SSE snapshot")
	}

	// 6. Concurrent duplicate-vote race from the SAME authenticated identity
	var dupOK, dupConflict atomic.Int32
	var dupWg sync.WaitGroup
	for i := 0; i < 8; i++ {
		dupWg.Add(1)
		go func() {
			defer dupWg.Done()
			r, _ := doJSON(t, owner, http.MethodPost, ts.URL+"/api/polls/"+pollID+"/vote", map[string]string{
				"option_id": "opt_1",
			})
			switch r.StatusCode {
			case http.StatusOK:
				dupOK.Add(1)
			case http.StatusConflict:
				dupConflict.Add(1)
			default:
				t.Errorf("unexpected status %d in concurrent duplicate test", r.StatusCode)
			}
		}()
	}
	dupWg.Wait()
	if dupOK.Load() != 1 || dupConflict.Load() != 7 {
		t.Fatalf("expected exactly 1 accepted and 7 rejected votes for same user, got ok=%d conflict=%d", dupOK.Load(), dupConflict.Load())
	}

	// Also verify anonymous signed-cookie duplicate rejection
	sameAnon := newJSONClient(t)
	resp, _ = doJSON(t, sameAnon, http.MethodPost, ts.URL+"/api/polls/"+pollID+"/vote", map[string]string{
		"option_id": "opt_2",
	})
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 on first anonymous vote, got %d", resp.StatusCode)
	}
	resp, _ = doJSON(t, sameAnon, http.MethodPost, ts.URL+"/api/polls/"+pollID+"/vote", map[string]string{
		"option_id": "opt_1",
	})
	if resp.StatusCode != http.StatusConflict {
		t.Fatalf("expected 409 on repeat vote from same cookie identity, got %d", resp.StatusCode)
	}

	// 7. Concurrent distinct voters
	const distinctVoters = 12
	var dWg sync.WaitGroup
	var dOK atomic.Int32
	for i := 0; i < distinctVoters; i++ {
		dWg.Add(1)
		opt := "opt_1"
		if i%3 == 0 {
			opt = "opt_2"
		}
		go func(optionID string) {
			defer dWg.Done()
			voter := newJSONClient(t)
			r, _ := doJSON(t, voter, http.MethodPost, ts.URL+"/api/polls/"+pollID+"/vote", map[string]string{
				"option_id": optionID,
			})
			if r.StatusCode == http.StatusOK {
				dOK.Add(1)
			}
		}(opt)
	}
	dWg.Wait()
	if dOK.Load() != distinctVoters {
		t.Fatalf("expected %d distinct votes to succeed, got %d", distinctVoters, dOK.Load())
	}

	// 8. Verify live SSE received updated total matching final GET
	_, finalBody := doJSON(t, anon, http.MethodGet, ts.URL+"/api/polls/"+pollID, nil)
	finalPoll := finalBody["poll"].(map[string]any)
	expectedTotal := int64(2 + distinctVoters)
	if int64(finalPoll["total_votes"].(float64)) != expectedTotal {
		t.Fatalf("expected total_votes=%d, got %v", expectedTotal, finalPoll["total_votes"])
	}

	var sawFinalSSE bool
	deadline := time.After(3 * time.Second)
	for !sawFinalSSE {
		select {
		case ev := <-eventCh:
			if ev.Type == realtime.EventVoteUpdated && ev.TotalVotes == expectedTotal {
				sawFinalSSE = true
			}
		case <-deadline:
			t.Fatalf("did not receive SSE vote_updated with total_votes=%d", expectedTotal)
		}
	}

	// 9. Owner closes poll -> voting rejected with 409
	resp, _ = doJSON(t, owner, http.MethodPost, ts.URL+"/api/polls/"+pollID+"/close", nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 closing poll, got %d", resp.StatusCode)
	}
	lateVoter := newJSONClient(t)
	resp, _ = doJSON(t, lateVoter, http.MethodPost, ts.URL+"/api/polls/"+pollID+"/vote", map[string]string{
		"option_id": "opt_1",
	})
	if resp.StatusCode != http.StatusConflict {
		t.Fatalf("expected 409 voting on closed poll, got %d", resp.StatusCode)
	}

	// Ensure options cannot be changed after votes exist
	resp, _ = doJSON(t, owner, http.MethodPatch, ts.URL+"/api/polls/"+pollID, map[string]any{
		"options": []string{"A", "B"},
		"status":  poll.StatusClosed,
	})
	if resp.StatusCode != http.StatusConflict {
		t.Fatalf("expected 409 modifying options after votes exist, got %d", resp.StatusCode)
	}
}
