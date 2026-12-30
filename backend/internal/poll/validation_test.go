package poll

import (
	"testing"
	"time"
)

func TestValidateCreateValid(t *testing.T) {
	now := time.Now().UTC()
	future := now.Add(2 * time.Hour).Format(time.RFC3339)
	hideResults := false

	got, fields := ValidateCreate(CreatePollRequest{
		Question:              "  Best backend language?  ",
		Description:           "Pick one for our API",
		Options:               []string{"Go", "Rust", "TypeScript"},
		Status:                "open",
		ShowResultsBeforeVote: &hideResults,
		ExpiresAt:             &future,
	}, now)
	if fields != nil {
		t.Fatalf("expected valid poll, got errors: %v", fields)
	}
	if got.Question != "Best backend language?" {
		t.Fatalf("expected trimmed question, got %q", got.Question)
	}
	if len(got.Options) != 3 || got.Options[0].ID != "opt_1" || got.Options[2].ID != "opt_3" {
		t.Fatalf("unexpected options: %+v", got.Options)
	}
	if got.ShowResultsBeforeVote {
		t.Fatal("expected ShowResultsBeforeVote to be false")
	}
}

func TestValidateCreateRejectsBadInputs(t *testing.T) {
	now := time.Now().UTC()
	past := now.Add(-time.Hour).Format(time.RFC3339)

	cases := []struct {
		name      string
		req       CreatePollRequest
		wantField string
	}{
		{
			name:      "short question",
			req:       CreatePollRequest{Question: "Hi?", Options: []string{"Yes", "No"}},
			wantField: "question",
		},
		{
			name:      "too few options",
			req:       CreatePollRequest{Question: "Only one choice?", Options: []string{"Solo"}},
			wantField: "options",
		},
		{
			name:      "too many options",
			req:       CreatePollRequest{Question: "Seven choices?", Options: []string{"1", "2", "3", "4", "5", "6", "7"}},
			wantField: "options",
		},
		{
			name:      "empty option",
			req:       CreatePollRequest{Question: "Blank option?", Options: []string{"Yes", "   "}},
			wantField: "options",
		},
		{
			name:      "case-insensitive duplicate options",
			req:       CreatePollRequest{Question: "Duplicate check?", Options: []string{"Go", "go"}},
			wantField: "options",
		},
		{
			name:      "past expiry",
			req:       CreatePollRequest{Question: "Expired poll?", Options: []string{"Yes", "No"}, ExpiresAt: &past},
			wantField: "expires_at",
		},
		{
			name:      "invalid status",
			req:       CreatePollRequest{Question: "Bad status?", Options: []string{"Yes", "No"}, Status: "closed"},
			wantField: "status",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, fields := ValidateCreate(tc.req, now)
			if fields == nil || fields[tc.wantField] == "" {
				t.Fatalf("expected error on field %q, got %v", tc.wantField, fields)
			}
		})
	}
}

func TestEffectiveStatusExpiration(t *testing.T) {
	now := time.Now().UTC()
	past := now.Add(-time.Minute)
	future := now.Add(time.Minute)

	pExpired := Poll{Status: StatusOpen, ExpiresAt: &past}
	if got := pExpired.EffectiveStatus(now); got != StatusClosed {
		t.Fatalf("expected expired poll to report closed, got %q", got)
	}

	pFuture := Poll{Status: StatusOpen, ExpiresAt: &future}
	if got := pFuture.EffectiveStatus(now); got != StatusOpen {
		t.Fatalf("expected unexpired poll to report open, got %q", got)
	}

	pDraft := Poll{Status: StatusDraft, ExpiresAt: &past}
	if got := pDraft.EffectiveStatus(now); got != StatusDraft {
		t.Fatalf("expected draft poll to stay draft, got %q", got)
	}
}
