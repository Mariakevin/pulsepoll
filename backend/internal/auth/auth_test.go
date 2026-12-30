package auth

import (
	"testing"
	"time"
)

func TestHashAndCheckPassword(t *testing.T) {
	hash, err := HashPassword("strong-password-123")
	if err != nil {
		t.Fatalf("HashPassword failed: %v", err)
	}
	if hash == "strong-password-123" {
		t.Fatal("password hash must not equal plaintext password")
	}
	if !CheckPassword(hash, "strong-password-123") {
		t.Fatal("expected password check to succeed")
	}
	if CheckPassword(hash, "wrong-password") {
		t.Fatal("expected password check to fail for wrong password")
	}
}

func TestValidateSignup(t *testing.T) {
	_, _, _, fields := ValidateSignup(SignupRequest{
		Name:     "A",
		Email:    "not-an-email",
		Password: "short",
	})
	if fields["name"] == "" || fields["email"] == "" || fields["password"] == "" {
		t.Fatalf("expected validation errors for all fields, got: %v", fields)
	}

	name, email, pw, fields := ValidateSignup(SignupRequest{
		Name:     "  Avery Patel  ",
		Email:    "  Avery@Example.COM ",
		Password: "secure-password-1",
	})
	if fields != nil {
		t.Fatalf("expected valid signup, got errors: %v", fields)
	}
	if name != "Avery Patel" || email != "avery@example.com" || pw != "secure-password-1" {
		t.Fatalf("unexpected normalized values: name=%q email=%q", name, email)
	}
}

func TestTokenManagerIssueAndVerify(t *testing.T) {
	tm := NewTokenManager("test-secret-key-at-least-32-bytes!!", time.Hour, false, "lax", "")
	token, err := tm.Issue("507f1f77bcf86cd799439011", "user@example.com")
	if err != nil {
		t.Fatalf("Issue failed: %v", err)
	}

	claims, err := tm.Verify(token)
	if err != nil {
		t.Fatalf("Verify failed: %v", err)
	}
	if claims.Subject != "507f1f77bcf86cd799439011" || claims.Email != "user@example.com" {
		t.Fatalf("unexpected claims: %+v", claims)
	}

	other := NewTokenManager("different-secret-key-at-least-32!!", time.Hour, false, "lax", "")
	if _, err := other.Verify(token); err == nil {
		t.Fatal("expected verification with different secret to fail")
	}

	expired := NewTokenManager("test-secret-key-at-least-32-bytes!!", -time.Minute, false, "lax", "")
	expiredTok, err := expired.Issue("507f1f77bcf86cd799439011", "user@example.com")
	if err != nil {
		t.Fatalf("Issue expired failed: %v", err)
	}
	if _, err := tm.Verify(expiredTok); err == nil {
		t.Fatal("expected expired token verification to fail")
	}
}
