package realtime

import (
	"context"
	"encoding/json"
	"log/slog"
	"strings"
	"sync"
	"time"

	"github.com/redis/go-redis/v9"
)

const channelPrefix = "channel:poll:"

// Hub multiplexes a single Redis Pub/Sub subscription across all local SSE viewers.
// Instead of opening one Redis connection per browser tab, every active poll shares
// one ref-counted subscription that automatically reconnects after transient errors.
type Hub struct {
	redis  *redis.Client
	mu     sync.RWMutex
	subs   map[string]map[chan Event]struct{}
	pubsub *redis.PubSub

	ctx       context.Context
	cancel    context.CancelFunc
	wg        sync.WaitGroup
	done      chan struct{}
	closeOnce sync.Once
}

// NewHub creates a Hub and starts its background Redis Pub/Sub listener loop.
func NewHub(rdb *redis.Client) *Hub {
	ctx, cancel := context.WithCancel(context.Background())
	h := &Hub{
		redis:  rdb,
		subs:   make(map[string]map[chan Event]struct{}),
		ctx:    ctx,
		cancel: cancel,
		done:   make(chan struct{}),
	}
	h.wg.Add(1)
	go h.runLoop()
	return h
}

// Subscribe registers a listener channel for events on pollID.
// The returned unsubscribe function must be called when the viewer disconnects.
func (h *Hub) Subscribe(pollID string) (<-chan Event, func()) {
	ch := make(chan Event, 32)
	var firstForPoll bool

	h.mu.Lock()
	group, exists := h.subs[pollID]
	if !exists {
		group = make(map[chan Event]struct{})
		h.subs[pollID] = group
		firstForPoll = true
	}
	group[ch] = struct{}{}
	ps := h.pubsub
	h.mu.Unlock()

	if firstForPoll && ps != nil {
		if err := ps.Subscribe(h.ctx, PollChannel(pollID)); err != nil && h.ctx.Err() == nil {
			slog.Warn("hub_subscribe_failed", "poll_id", pollID, "err", err)
		}
	}

	var once sync.Once
	unsubscribe := func() {
		once.Do(func() {
			var lastForPoll bool
			h.mu.Lock()
			if group, ok := h.subs[pollID]; ok {
				delete(group, ch)
				if len(group) == 0 {
					delete(h.subs, pollID)
					lastForPoll = true
				}
			}
			ps := h.pubsub
			h.mu.Unlock()

			if lastForPoll && ps != nil {
				unsubCtx, cancelUnsub := context.WithTimeout(context.Background(), 5*time.Second)
				err := ps.Unsubscribe(unsubCtx, PollChannel(pollID))
				cancelUnsub()
				if err != nil && h.ctx.Err() == nil {
					slog.Warn("hub_unsubscribe_failed", "poll_id", pollID, "err", err)
				}
			}
		})
	}

	return ch, unsubscribe
}

// Done is closed when the Hub shuts down; SSE handlers exit on it.
func (h *Hub) Done() <-chan struct{} { return h.done }

// Close shuts down the background listener and releases Redis resources.
func (h *Hub) Close() {
	h.closeOnce.Do(func() { close(h.done) })
	h.cancel()
	h.mu.Lock()
	ps := h.pubsub
	h.pubsub = nil
	h.mu.Unlock()
	if ps != nil {
		_ = ps.Close()
	}
	h.wg.Wait()
}

func (h *Hub) runLoop() {
	defer h.wg.Done()

	backoff := 250 * time.Millisecond
	firstConnect := true

	for {
		if h.ctx.Err() != nil {
			return
		}

		// Snapshot currently subscribed poll IDs.
		h.mu.RLock()
		channels := make([]string, 0, len(h.subs))
		for pollID := range h.subs {
			channels = append(channels, PollChannel(pollID))
		}
		h.mu.RUnlock()

		ps := h.redis.Subscribe(h.ctx, channels...)
		if len(channels) == 0 {
			// When no polls are subscribed yet, Ping forces an immediate connection
			// and ack so h.pubsub is ready before the first viewer arrives.
			if err := ps.Ping(h.ctx); err != nil {
				_ = ps.Close()
				if h.ctx.Err() != nil {
					return
				}
				slog.Warn("hub_redis_ping_failed", "err", err, "retry_in", backoff.String())
				select {
				case <-time.After(backoff):
				case <-h.ctx.Done():
					return
				}
				if backoff < 5*time.Second {
					backoff *= 2
				}
				continue
			}
		}
		if _, err := ps.ReceiveTimeout(h.ctx, 5*time.Second); err != nil {
			_ = ps.Close()
			if h.ctx.Err() != nil {
				return
			}
			slog.Warn("hub_redis_connect_failed", "err", err, "retry_in", backoff.String())
			select {
			case <-time.After(backoff):
			case <-h.ctx.Done():
				return
			}
			if backoff < 5*time.Second {
				backoff *= 2
			}
			continue
		}

		h.mu.Lock()
		h.pubsub = ps
		// Subscribe any poll IDs added while we were connecting.
		var missedChannels []string
		existing := make(map[string]struct{}, len(channels))
		for _, ch := range channels {
			existing[ch] = struct{}{}
		}
		for pollID := range h.subs {
			ch := PollChannel(pollID)
			if _, ok := existing[ch]; !ok {
				missedChannels = append(missedChannels, ch)
			}
		}
		h.mu.Unlock()

		if len(missedChannels) > 0 {
			_ = ps.Subscribe(h.ctx, missedChannels...)
		}

		// Reset backoff on healthy connection.
		backoff = 250 * time.Millisecond
		if !firstConnect {
			slog.Info("hub_redis_reconnected")
			h.broadcastResyncAll()
		}
		firstConnect = false

		// Drain incoming Pub/Sub messages until connection closes or context cancels.
		msgCh := ps.Channel(redis.WithChannelSize(256))
	readLoop:
		for {
			select {
			case <-h.ctx.Done():
				_ = ps.Close()
				return
			case msg, ok := <-msgCh:
				if !ok {
					slog.Warn("hub_redis_channel_closed")
					break readLoop
				}
				h.handleMessage(msg)
			}
		}

		h.mu.Lock()
		if h.pubsub == ps {
			h.pubsub = nil
		}
		h.mu.Unlock()
		_ = ps.Close()
	}
}

func (h *Hub) handleMessage(msg *redis.Message) {
	pollID := strings.TrimPrefix(msg.Channel, channelPrefix)
	if pollID == "" || pollID == msg.Channel {
		return
	}

	var ev Event
	if err := json.Unmarshal([]byte(msg.Payload), &ev); err != nil {
		slog.Warn("hub_invalid_event_payload", "channel", msg.Channel, "err", err)
		return
	}
	if ev.PollID == "" {
		ev.PollID = pollID
	}

	h.broadcast(pollID, ev)
}

func (h *Hub) broadcast(pollID string, ev Event) {
	h.mu.RLock()
	group, ok := h.subs[pollID]
	if !ok || len(group) == 0 {
		h.mu.RUnlock()
		return
	}
	targets := make([]chan Event, 0, len(group))
	for ch := range group {
		targets = append(targets, ch)
	}
	h.mu.RUnlock()

	for _, ch := range targets {
		select {
		case ch <- ev:
		default:
			// Slow consumer: signal a resync rather than blocking Redis dispatch.
			select {
			case <-ch:
			default:
			}
			select {
			case ch <- Event{
				Type:      EventResync,
				PollID:    pollID,
				UpdatedAt: time.Now().UTC(),
			}:
			default:
			}
		}
	}
}

func (h *Hub) broadcastResyncAll() {
	h.mu.RLock()
	pollIDs := make([]string, 0, len(h.subs))
	for pollID := range h.subs {
		pollIDs = append(pollIDs, pollID)
	}
	h.mu.RUnlock()

	now := time.Now().UTC()
	for _, pollID := range pollIDs {
		h.broadcast(pollID, Event{
			Type:      EventResync,
			PollID:    pollID,
			UpdatedAt: now,
		})
	}
}
