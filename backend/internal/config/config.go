package config

import (
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
)

// Config holds validated runtime configuration loaded from environment variables.
type Config struct {
	Port                string
	Env                 string
	PublicAppURL        string
	CORSOrigins         []string
	MongoURI            string
	MongoDB             string
	RedisURL            string
	RedisPollTTL        time.Duration
	JWTSecret           string
	VoterSecret         string
	JWTTTL              time.Duration
	CookieSecure        bool
	CookieSameSite      string
	CookieDomain        string
	RateLimitEnabled    bool
	MaxBodyBytes        int64
}

// Load reads environment variables, applies safe development defaults, and validates constraints.
func Load() (*Config, error) {
	env := strings.ToLower(getEnv("ENV", "development"))
	isProd := env == "production" || env == "prod"

	port := getEnv("PORT", "8080")
	publicAppURL := strings.TrimRight(getEnv("PUBLIC_APP_URL", "http://localhost:5173"), "/")

	corsRaw := getEnv("CORS_ORIGINS", publicAppURL+",http://localhost:5173,http://localhost:3000")
	corsOrigins := splitAndClean(corsRaw)
	if len(corsOrigins) == 0 {
		return nil, errors.New("CORS_ORIGINS must include at least one allowed origin")
	}

	mongoURI := getEnv("MONGO_URI", "mongodb://localhost:27017")
	mongoDB := getEnv("MONGO_DB", "pulsepoll")
	redisURL := getEnv("REDIS_URL", "redis://localhost:6379/0")

	ttlSec, err := getEnvInt("REDIS_POLL_TTL_SECONDS", 86400)
	if err != nil || ttlSec < 60 {
		return nil, fmt.Errorf("REDIS_POLL_TTL_SECONDS must be an integer >= 60")
	}

	jwtHours, err := getEnvInt("JWT_TTL_HOURS", 24)
	if err != nil || jwtHours < 1 || jwtHours > 720 {
		return nil, fmt.Errorf("JWT_TTL_HOURS must be an integer between 1 and 720")
	}

	jwtSecret := os.Getenv("JWT_SECRET")
	voterSecret := os.Getenv("VOTER_SECRET")
	if isProd {
		if len(jwtSecret) < 32 {
			return nil, errors.New("JWT_SECRET must be at least 32 characters in production")
		}
		if len(voterSecret) < 32 {
			return nil, errors.New("VOTER_SECRET must be at least 32 characters in production")
		}
		if jwtSecret == voterSecret {
			return nil, errors.New("VOTER_SECRET must be distinct from JWT_SECRET in production")
		}
	} else {
		if jwtSecret == "" {
			jwtSecret = "dev-only-jwt-secret-change-me-in-production-32bytes"
		}
		if voterSecret == "" {
			voterSecret = "dev-only-voter-secret-change-me-in-production-32bytes"
		}
	}

	cookieSecure, err := getEnvBool("COOKIE_SECURE", isProd)
	if err != nil {
		return nil, fmt.Errorf("COOKIE_SECURE must be a boolean: %w", err)
	}

	cookieSameSite := strings.ToLower(getEnv("COOKIE_SAMESITE", "lax"))
	switch cookieSameSite {
	case "lax", "strict", "none":
	default:
		return nil, errors.New("COOKIE_SAMESITE must be one of: lax, strict, none")
	}
	if cookieSameSite == "none" && !cookieSecure {
		return nil, errors.New("COOKIE_SECURE must be true when COOKIE_SAMESITE is none")
	}

	rateLimitEnabled, err := getEnvBool("RATE_LIMIT_ENABLED", true)
	if err != nil {
		return nil, fmt.Errorf("RATE_LIMIT_ENABLED must be a boolean: %w", err)
	}

	return &Config{
		Port:             port,
		Env:              env,
		PublicAppURL:     publicAppURL,
		CORSOrigins:      corsOrigins,
		MongoURI:         mongoURI,
		MongoDB:          mongoDB,
		RedisURL:         redisURL,
		RedisPollTTL:     time.Duration(ttlSec) * time.Second,
		JWTSecret:        jwtSecret,
		VoterSecret:      voterSecret,
		JWTTTL:           time.Duration(jwtHours) * time.Hour,
		CookieSecure:     cookieSecure,
		CookieSameSite:   cookieSameSite,
		CookieDomain:     strings.TrimSpace(os.Getenv("COOKIE_DOMAIN")),
		RateLimitEnabled: rateLimitEnabled,
		MaxBodyBytes:     1 << 20, // 1 MiB
	}, nil
}

// IsProduction returns true when running in production mode.
func (c *Config) IsProduction() bool {
	return c.Env == "production" || c.Env == "prod"
}

func getEnv(key, fallback string) string {
	val := strings.TrimSpace(os.Getenv(key))
	if val == "" {
		return fallback
	}
	return val
}

func getEnvInt(key string, fallback int) (int, error) {
	val := strings.TrimSpace(os.Getenv(key))
	if val == "" {
		return fallback, nil
	}
	return strconv.Atoi(val)
}

func getEnvBool(key string, fallback bool) (bool, error) {
	val := strings.TrimSpace(os.Getenv(key))
	if val == "" {
		return fallback, nil
	}
	return strconv.ParseBool(val)
}

func splitAndClean(raw string) []string {
	parts := strings.Split(raw, ",")
	seen := make(map[string]struct{}, len(parts))
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		cleaned := strings.TrimRight(strings.TrimSpace(p), "/")
		if cleaned == "" {
			continue
		}
		if _, ok := seen[cleaned]; !ok {
			seen[cleaned] = struct{}{}
			out = append(out, cleaned)
		}
	}
	return out
}
