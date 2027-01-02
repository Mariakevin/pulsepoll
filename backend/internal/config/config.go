package config

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

// Config holds validated runtime configuration loaded from environment variables.
type Config struct {
	Port              string
	Env               string
	PublicAppURL      string
	CORSOrigins       []string
	MongoURI          string
	MongoDB           string
	RedisURL          string
	RedisPollTTL      time.Duration
	JWTSecret         string
	VoterSecret       string
	JWTTTL            time.Duration
	CookieSecure      bool
	CookieSameSite    string
	CookieDomain      string
	RateLimitEnabled  bool
	RequireAuthToVote bool
	MaxBodyBytes      int64
	TrustedProxies    []string
}

// Load reads environment variables, applies safe development defaults, and validates constraints.
func Load() (*Config, error) {
	env := strings.ToLower(getEnv("ENV", "development"))
	isProd := env != "development" // only explicit development gets dev defaults; anything else is hardened

	port := getEnv("PORT", "8080")
	publicAppURL := strings.TrimRight(getEnv("PUBLIC_APP_URL", "http://localhost:5173"), "/")

	corsRaw := strings.TrimSpace(os.Getenv("CORS_ORIGINS"))
	if corsRaw == "" {
		if isProd {
			corsRaw = publicAppURL
		} else {
			corsRaw = publicAppURL + ",http://localhost:5173,http://localhost:3000"
		}
	}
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
	if err != nil || jwtHours < 1 || jwtHours > 168 {
		return nil, fmt.Errorf("JWT_TTL_HOURS must be an integer between 1 and 168")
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

	if isProd {
		if strings.TrimSpace(os.Getenv("MONGO_URI")) == "" {
			return nil, errors.New("MONGO_URI is required in production")
		}
		if strings.TrimSpace(os.Getenv("REDIS_URL")) == "" {
			return nil, errors.New("REDIS_URL is required in production")
		}
		if err := validateProdPublicURL(publicAppURL); err != nil {
			return nil, err
		}
		hasGoodOrigin := false
		for _, origin := range corsOrigins {
			if origin == "*" {
				return nil, errors.New("CORS_ORIGINS must not contain '*' in production")
			}
			if isHTTPSOrigin(origin) {
				hasGoodOrigin = true
			}
		}
		if !hasGoodOrigin {
			return nil, errors.New("CORS_ORIGINS must include at least one https origin in production")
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

	// Voting requires an authenticated account by default. Anonymous link
	// voting is opt-in only via ALLOW_ANONYMOUS_VOTING=true.
	allowAnonymousVoting, err := getEnvBool("ALLOW_ANONYMOUS_VOTING", false)
	if err != nil {
		return nil, fmt.Errorf("ALLOW_ANONYMOUS_VOTING must be a boolean: %w", err)
	}

	rateLimitEnabled, err := getEnvBool("RATE_LIMIT_ENABLED", true)
	if err != nil {
		return nil, fmt.Errorf("RATE_LIMIT_ENABLED must be a boolean: %w", err)
	}

	return &Config{
		Port:              port,
		Env:               env,
		PublicAppURL:      publicAppURL,
		CORSOrigins:       corsOrigins,
		MongoURI:          mongoURI,
		MongoDB:           mongoDB,
		RedisURL:          redisURL,
		RedisPollTTL:      time.Duration(ttlSec) * time.Second,
		JWTSecret:         jwtSecret,
		VoterSecret:       voterSecret,
		JWTTTL:            time.Duration(jwtHours) * time.Hour,
		CookieSecure:      cookieSecure,
		CookieSameSite:    cookieSameSite,
		CookieDomain:      strings.TrimSpace(os.Getenv("COOKIE_DOMAIN")),
		RequireAuthToVote: !allowAnonymousVoting,
		RateLimitEnabled:  rateLimitEnabled,
		MaxBodyBytes:      1 << 20, // 1 MiB
		TrustedProxies:    parseTrustedProxies(),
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

// parseTrustedProxies resolves TRUSTED_PROXIES: unset defaults to private
// ranges (Docker bridge + typical PaaS load balancers), "*" trusts all,
// empty trusts none.
func parseTrustedProxies() []string {
	raw, present := os.LookupEnv("TRUSTED_PROXIES")
	if !present {
		return []string{"10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10"}
	}
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	if raw == "*" {
		return []string{"*"}
	}
	cleaned := splitAndClean(raw)
	if len(cleaned) == 0 {
		return nil
	}
	return cleaned
}

func isLocalHost(host string) bool {
	h := strings.ToLower(host)
	return h == "localhost" || h == "127.0.0.1" || h == "::1"
}

func validateProdPublicURL(raw string) error {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Host == "" || isLocalHost(u.Hostname()) {
		return errors.New("PUBLIC_APP_URL must be a public https URL in production")
	}
	return nil
}

func isHTTPSOrigin(origin string) bool {
	u, err := url.Parse(origin)
	return err == nil && u.Scheme == "https" && u.Host != "" && !isLocalHost(u.Hostname())
}
