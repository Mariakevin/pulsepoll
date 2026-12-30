package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/pulsepoll/backend/internal/config"
	"github.com/pulsepoll/backend/internal/realtime"
	"github.com/pulsepoll/backend/internal/server"
	"github.com/pulsepoll/backend/internal/storage"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{
		Level: slog.LevelInfo,
	}))
	slog.SetDefault(logger)

	cfg, err := config.Load()
	if err != nil {
		slog.Error("invalid_config", "err", err)
		os.Exit(1)
	}

	startupCtx, cancelStartup := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancelStartup()

	mongoClient, err := storage.NewMongo(startupCtx, cfg.MongoURI, cfg.MongoDB)
	if err != nil {
		slog.Error("mongodb_init_failed", "err", err)
		os.Exit(1)
	}

	redisClient, err := storage.NewRedis(startupCtx, cfg.RedisURL)
	if err != nil {
		slog.Error("redis_init_failed", "err", err)
		_ = mongoClient.Close(context.Background())
		os.Exit(1)
	}

	hub := realtime.NewHub(redisClient)
	router := server.NewRouter(server.Dependencies{
		Config:    cfg,
		Mongo:     mongoClient,
		Redis:     redisClient,
		Hub:       hub,
		StartedAt: time.Now().UTC(),
	})

	httpServer := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           router,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       15 * time.Second,
		// WriteTimeout is intentionally 0 so SSE streams remain open indefinitely;
		// normal JSON handlers finish quickly and proxies enforce upstream timeouts.
		WriteTimeout: 0,
		IdleTimeout:  60 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		slog.Info("server_starting", "port", cfg.Port, "env", cfg.Env)
		if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)

	select {
	case sig := <-stop:
		slog.Info("shutdown_signal_received", "signal", sig.String())
	case err := <-errCh:
		slog.Error("http_server_failed", "err", err)
	}

	shutdownCtx, cancelShutdown := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancelShutdown()

	hub.Close()
	if err := httpServer.Shutdown(shutdownCtx); err != nil {
		slog.Error("http_shutdown_error", "err", err)
	}
	if err := redisClient.Close(); err != nil {
		slog.Warn("redis_close_error", "err", err)
	}
	if err := mongoClient.Close(shutdownCtx); err != nil {
		slog.Warn("mongo_close_error", "err", err)
	}

	slog.Info("server_stopped")
}
