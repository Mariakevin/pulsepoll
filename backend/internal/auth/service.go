package auth

import (
	"context"
	"errors"
	"fmt"
	"net/mail"
	"strings"
	"time"
	"unicode/utf8"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
)

// dummyPasswordHash lets Login spend equal bcrypt time for unknown emails,
// so response timing does not reveal whether an account exists.
var dummyPasswordHash string

func init() {
	h, _ := HashPassword("pulsepoll-timing-dummy-password")
	dummyPasswordHash = h
}

var (
	ErrEmailTaken         = errors.New("an account with this email already exists")
	ErrInvalidCredentials = errors.New("invalid email or password")
	ErrUserNotFound       = errors.New("user not found")
)

// FieldValidationError carries per-field validation messages.
type FieldValidationError struct {
	Fields map[string]string
}

func (e *FieldValidationError) Error() string {
	return "validation failed"
}

// Service handles user registration, authentication, and lookup.
type Service struct {
	users *mongo.Collection
}

// NewService creates a new auth Service backed by the users collection.
func NewService(db *mongo.Database) *Service {
	return &Service{
		users: db.Collection("users"),
	}
}

// ValidateSignup validates and normalizes signup input.
func ValidateSignup(req SignupRequest) (name, email, password string, fields map[string]string) {
	fields = make(map[string]string)
	name = strings.TrimSpace(req.Name)
	email = strings.ToLower(strings.TrimSpace(req.Email))
	password = req.Password

	nameLen := utf8.RuneCountInString(name)
	if nameLen < 2 || nameLen > 60 {
		fields["name"] = "Name must be between 2 and 60 characters."
	}

	if email == "" || len(email) > 254 {
		fields["email"] = "Enter a valid email address."
	} else if addr, err := mail.ParseAddress(email); err != nil || strings.ToLower(addr.Address) != email {
		fields["email"] = "Enter a valid email address."
	}

	pwLen := utf8.RuneCountInString(password)
	if pwLen < 8 {
		fields["password"] = "Password must be at least 8 characters."
	} else if len(password) > 72 {
		// bcrypt silently truncates passwords longer than 72 bytes.
		fields["password"] = "Password must be 72 bytes or fewer."
	}

	if len(fields) == 0 {
		return name, email, password, nil
	}
	return name, email, password, fields
}

// ValidateLogin validates and normalizes login input.
func ValidateLogin(req LoginRequest) (email, password string, fields map[string]string) {
	fields = make(map[string]string)
	email = strings.ToLower(strings.TrimSpace(req.Email))
	password = req.Password

	if email == "" || len(email) > 254 {
		fields["email"] = "Enter your email address."
	}
	if password == "" {
		fields["password"] = "Enter your password."
	}

	if len(fields) == 0 {
		return email, password, nil
	}
	return email, password, fields
}

// Signup creates a new user with a bcrypt-hashed password.
func (s *Service) Signup(ctx context.Context, req SignupRequest) (*User, error) {
	name, email, password, fields := ValidateSignup(req)
	if fields != nil {
		return nil, &FieldValidationError{Fields: fields}
	}

	hash, err := HashPassword(password)
	if err != nil {
		return nil, fmt.Errorf("hash password: %w", err)
	}

	user := &User{
		ID:           primitive.NewObjectID(),
		Name:         name,
		Email:        email,
		PasswordHash: hash,
		CreatedAt:    time.Now().UTC(),
	}

	if _, err := s.users.InsertOne(ctx, user); err != nil {
		if mongo.IsDuplicateKeyError(err) {
			return nil, ErrEmailTaken
		}
		return nil, fmt.Errorf("insert user: %w", err)
	}

	return user, nil
}

// Login verifies email and password and returns the matching user.
func (s *Service) Login(ctx context.Context, req LoginRequest) (*User, error) {
	email, password, fields := ValidateLogin(req)
	if fields != nil {
		return nil, &FieldValidationError{Fields: fields}
	}

	var user User
	err := s.users.FindOne(ctx, bson.M{"email": email}).Decode(&user)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			_ = CheckPassword(dummyPasswordHash, password)
			return nil, ErrInvalidCredentials
		}
		return nil, fmt.Errorf("find user: %w", err)
	}

	if !CheckPassword(user.PasswordHash, password) {
		return nil, ErrInvalidCredentials
	}

	return &user, nil
}

// GetByID fetches a user by hex ObjectID.
func (s *Service) GetByID(ctx context.Context, userID string) (*User, error) {
	oid, err := primitive.ObjectIDFromHex(userID)
	if err != nil {
		return nil, ErrUserNotFound
	}

	var user User
	err = s.users.FindOne(ctx, bson.M{"_id": oid}).Decode(&user)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, ErrUserNotFound
		}
		return nil, fmt.Errorf("find user by id: %w", err)
	}

	return &user, nil
}
