package poll

import (
	"fmt"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	MinQuestionLen    = 5
	MaxQuestionLen    = 200
	MaxDescriptionLen = 600
	MinOptions        = 2
	MaxOptions        = 6
	MinOptionLen      = 1
	MaxOptionLen      = 100
)

// FieldValidationError carries per-field validation error messages.
type FieldValidationError struct {
	Fields map[string]string
}

func (e *FieldValidationError) Error() string {
	return "validation failed"
}

// ValidatedCreate holds sanitized poll creation values.
type ValidatedCreate struct {
	Question              string
	Description           string
	Options               []Option
	Status                string
	ShowResultsBeforeVote bool
	ExpiresAt             *time.Time
}

// ValidateCreate validates and sanitizes a CreatePollRequest.
func ValidateCreate(req CreatePollRequest, now time.Time) (*ValidatedCreate, map[string]string) {
	fields := make(map[string]string)

	question := strings.TrimSpace(req.Question)
	qLen := utf8.RuneCountInString(question)
	if qLen < MinQuestionLen || qLen > MaxQuestionLen {
		fields["question"] = fmt.Sprintf("Question must be between %d and %d characters.", MinQuestionLen, MaxQuestionLen)
	}

	description := strings.TrimSpace(req.Description)
	if utf8.RuneCountInString(description) > MaxDescriptionLen {
		fields["description"] = fmt.Sprintf("Description must be %d characters or fewer.", MaxDescriptionLen)
	}

	options, optErr := validateOptions(req.Options)
	if optErr != "" {
		fields["options"] = optErr
	}

	status := strings.ToLower(strings.TrimSpace(req.Status))
	if status == "" {
		status = StatusOpen
	}
	if status != StatusDraft && status != StatusOpen {
		fields["status"] = "Status must be either 'open' or 'draft'."
	}

	showResults := true
	if req.ShowResultsBeforeVote != nil {
		showResults = *req.ShowResultsBeforeVote
	}

	var expiresAt *time.Time
	if req.ExpiresAt != nil && strings.TrimSpace(*req.ExpiresAt) != "" {
		parsed, err := parseFutureTime(*req.ExpiresAt, now)
		if err != nil {
			fields["expires_at"] = err.Error()
		} else {
			expiresAt = parsed
		}
	}

	if len(fields) > 0 {
		return nil, fields
	}

	return &ValidatedCreate{
		Question:              question,
		Description:           description,
		Options:               options,
		Status:                status,
		ShowResultsBeforeVote: showResults,
		ExpiresAt:             expiresAt,
	}, nil
}

// validateOptions enforces 2-6 non-empty, unique (case-insensitive) options within length bounds.
func validateOptions(raw []string) ([]Option, string) {
	cleaned := make([]string, 0, len(raw))
	seen := make(map[string]struct{}, len(raw))

	for _, item := range raw {
		text := strings.TrimSpace(item)
		if text == "" {
			return nil, "Options cannot be empty."
		}
		textLen := utf8.RuneCountInString(text)
		if textLen < MinOptionLen || textLen > MaxOptionLen {
			return nil, fmt.Sprintf("Each option must be between %d and %d characters.", MinOptionLen, MaxOptionLen)
		}
		lower := strings.ToLower(text)
		if _, dup := seen[lower]; dup {
			return nil, fmt.Sprintf("Duplicate option \"%s\" is not allowed.", text)
		}
		seen[lower] = struct{}{}
		cleaned = append(cleaned, text)
	}

	if len(cleaned) < MinOptions || len(cleaned) > MaxOptions {
		return nil, fmt.Sprintf("Provide between %d and %d options.", MinOptions, MaxOptions)
	}

	options := make([]Option, len(cleaned))
	for i, text := range cleaned {
		options[i] = Option{
			ID:   fmt.Sprintf("opt_%d", i+1),
			Text: text,
		}
	}
	return options, ""
}

func parseFutureTime(raw string, now time.Time) (*time.Time, error) {
	raw = strings.TrimSpace(raw)
	parsed, err := time.Parse(time.RFC3339, raw)
	if err != nil {
		return nil, fmt.Errorf("Closing date must be a valid ISO-8601 timestamp.")
	}
	utc := parsed.UTC()
	if !utc.After(now.Add(30 * time.Second)) {
		return nil, fmt.Errorf("Closing date must be in the future.")
	}
	return &utc, nil
}
