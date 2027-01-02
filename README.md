# PulsePoll — Real-Time Live Polling Tool

PulsePoll is a full-stack live polling application built with **React**, **Go (Gin)**, **MongoDB**, and **Redis**. Create a poll, share a public link or QR code, and watch audience votes stream into every open browser tab with zero page refreshes.

## Stack & Responsibilities

| Layer | Technology | What It Actually Does |
| --- | --- | --- |
| **Frontend** | React 18, TypeScript, Vite, Tailwind CSS v4 | Auth UI, poll management dashboard, voting page, QR share modal, animated live result bars, SSE client with automatic reconnect |
| **Backend** | Go 1.24, Gin | Input validation, bcrypt auth, HttpOnly JWT sessions, HMAC-signed voter identity, ownership checks, rate-limiting middleware, multiplexed SSE hub |
| **Database** | MongoDB | Durable source of truth for `users`, `polls`, and immutable `votes` (with a unique compound index on `(poll_id, voter_key)`) |
| **Realtime & Cache** | Redis | Warm vote counts hash (`poll:{id}:counts`), duplicate fast-path set (`poll:{id}:voters`), atomic Lua vote update + monotonic `version`, distributed cache-hydration lock, fixed-window rate limits, and Pub/Sub broadcast (`channel:poll:{id}`) |

## Architecture Overview

```text
Browser (Vote) ──POST /api/polls/:id/vote──▶ Go (Gin)
                                               │
                                               ├── 1. Fast duplicate check (Redis SISMEMBER)
                                               ├── 2. Durable insert (MongoDB unique poll_id+voter_key)
                                               ├── 3. Atomic Lua script (Redis SADD + HINCRBY + INCR version + EXPIRE)
                                               └── 4. Publish vote_updated (Redis PUBLISH channel:poll:{id})
                                                               │
All Viewers ◀──SSE /api/polls/:id/events──── Multiplexed Hub ◀─┘
```

### Why write MongoDB first, then Redis Lua?
- Two concurrent duplicate votes from the same identity hit MongoDB's unique index `(poll_id, voter_key)`. Exactly one succeeds; the other returns `409 Conflict`.
- A vote is never acknowledged or broadcast until it is durably committed.
- If Redis restarts or a poll's cache TTL expires, the next read or vote checks `poll:{id}:ready`, acquires a short distributed lock (`SET NX PX`), and rebuilds counts + voters from MongoDB automatically.
- Each vote increments a monotonic `poll:{id}:version` counter inside Redis Lua so out-of-order events can never move UI bars backward.

### Voting Auth & Duplicate-Vote Strategy
- **Login required to vote (default):** Anonymous voting is off by default (code default, `docker-compose.yml`, and `render.yaml`). Someone who only has a poll link can view the poll and live results, but must log in or sign up before casting a vote. Creating and managing polls already required authentication and ownership.
- **Logged-in users** are keyed by `user:<object_id>` so they cannot vote twice across devices, combined with Redis per-IP-per-poll rate limiting (`30 req/min`).
- **Optional anonymous mode (`ALLOW_ANONYMOUS_VOTING=true`):** anonymous voters receive an `HttpOnly`, HMAC-SHA256-signed `pulsepoll_voter` cookie (`anon:<random_id>`), with HMAC-signed `X-Voter-Token` fallback. Identity-switch protection links anonymous and user identities in Redis so logging in or out in the same browser still counts as one vote; clearing cookies *and* local storage resets an anonymous identity (accepted tradeoff of that optional mode).
- **Cross-site resilience (`.onrender.com` / Safari / Brave / Incognito):** Because Render static and web services sit on separate subdomains under the Public Suffix List, browsers that block third-party cookies may drop cross-site cookies. To stay resilient, the backend also returns the JWT (stored in `sessionStorage` and sent via `Authorization: Bearer`) and echoes the HMAC-signed opaque voter token (stored in `localStorage` and sent via `X-Voter-Token`). Cookies remain primary; both headers are strictly verified server-side.
- In the default login-required mode, a vote is tied to a real account and cannot be reset by clearing browser data.

## Data Design & Architecture Decisions

- **MongoDB collections:** `users` (unique email), `polls` (embedded options, owner+created index), `votes` (immutable; unique `(poll_id, voter_key)`), and `poll_results` — a materialized read model (`_id = poll_id`, per-option `counts`, `total_votes`, `version`) incremented atomically (`$inc`) on every committed vote. Dashboard listing reads it in one bulk query instead of aggregating votes per poll.
- **Durable poll version:** every poll document carries a monotonic `version` incremented atomic­ally on each vote/poll update (`FindOneAndUpdate $inc`). It seeds the Redis version counter after cache loss, so SSE ordering survives Redis flushes/eviction. Live event versions come from the Redis Lua counter, which assigns them in apply order (highest version ⇒ complete total).
- **Per-poll derived voter keys:** stored voter keys are `HMAC-SHA256(secret, poll_id + "|" + identity)` (`vk:…`), never raw `user:<id>`/`anon:<id>`. A database dump therefore cannot correlate one voter's choices across polls. (Tradeoff: pre-migration votes keep legacy keys; flushing Redis rebuilds caches from MongoDB.)
- **Redis keyspace:** hash-tagged per poll (`poll:{id}:counts|voters|choices|version|ready|lock`) so cluster slots co-locate; TTLs are **anchored** to poll lifecycle (expiry + 24h grace, else creation + 30d cap) instead of sliding on every vote.
- **Hydration:** cache rebuilds coalesce via in-process `singleflight` plus a Redis lock with fencing tokens — a slow hydrator whose lock was superseded aborts its write instead of overwriting newer counts; writes are transactional (`TxPipeline` + Lua version seeding).
- **Realtime transport choice:** Redis Pub/Sub + SSE with snapshot-on-(re)connect and client resync was chosen over Redis Streams. Streams would add durable replay (`Last-Event-ID`), but the snapshot+resync pattern already guarantees no missed visible state with far less memory/complexity; revisit Streams only if offline event replay is ever required.

## Repository Structure

```text
/frontend           React + TypeScript + Vite app (served by Nginx in Docker)
  /src/api          Typed API client wrappers
  /src/components   Reusable UI (ResultBars, PollForm, ShareModal, ConnectionBadge...)
  /src/context      AuthContext session management
  /src/hooks        usePollEvents (SSE + reconnect), useDocumentTitle
  /src/pages        Landing, Login, Signup, Dashboard, Create/Edit, Live Poll, 404
  /src/test         Vitest + React Testing Library tests
/backend            Go + Gin service
  /cmd/server       Server bootstrap & graceful shutdown
  /internal/config  Environment config & strict production validation
  /internal/storage MongoDB (indexes) & Redis connection setup
  /internal/httpx   Consistent JSON error envelope helpers
  /internal/middleware CORS allowlist, Origin CSRF guard, body limits, logging, Redis rate limiter
  /internal/auth    bcrypt password hashing, JWT cookies, RequireAuth/OptionalAuth
  /internal/poll    Validation, CRUD, Redis cache hydration, privacy filtering
  /internal/vote    Signed voter cookies, atomic vote orchestration
  /internal/realtime Multiplexed Redis Pub/Sub Hub & SSE handler
  /internal/server  Route wiring & /api/health endpoint
/scripts            End-to-end smoke test script
docker-compose.yml  Full local stack (MongoDB + Redis + Go backend + Nginx/React)
render.yaml         Render deployment blueprint
.env.example        All supported environment variables
```

## Quick Start (Docker Compose — Recommended)

Requires Docker and Docker Compose (no local Go, MongoDB, or Redis needed):

```bash
docker compose up --build
```

Then open **http://localhost:3000**.

- Frontend + `/api` reverse proxy (with `proxy_buffering off` for SSE): `http://localhost:3000`
- Direct Go API health check: `http://localhost:8080/api/health`
- MongoDB: `localhost:27017`
- Redis: `localhost:6379`

### Run the end-to-end smoke test

```bash
bash scripts/smoke-test.sh http://localhost:3000
```

This tests health check, signup, poll creation, live SSE snapshot + `vote_updated`, duplicate rejection (`409`), closing the poll, closed-poll vote rejection (`409`), and cleanup.

## Local Development (Without Docker for App Code)

1. Start MongoDB and Redis:
   ```bash
   docker compose up -d mongo redis
   ```
2. Copy `.env.example` to `.env` and start the Go backend:
   ```bash
   cd backend
   go mod tidy
   go run ./cmd/server
   ```
3. In another terminal, start the React dev server (proxies `/api` to `localhost:8080`):
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
4. Open **http://localhost:5173**.

## API Endpoints

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Pings MongoDB and Redis |
| `POST` | `/api/auth/signup` | Public | Register account, set HttpOnly JWT cookie |
| `POST` | `/api/auth/login` | Public | Sign in, set HttpOnly JWT cookie |
| `POST` | `/api/auth/logout` | Public | Clear session cookie |
| `GET` | `/api/auth/me` | Required | Return current authenticated user |
| `GET` | `/api/polls` | Required | List polls owned by current user with live totals |
| `POST` | `/api/polls` | Required | Create a poll (2–6 unique options, optional description/expiry, privacy toggle) |
| `GET` | `/api/polls/:id` | Optional | Fetch poll details and live counts snapshot |
| `PATCH` | `/api/polls/:id` | Owner | Edit poll metadata, status, or options (options locked once votes exist) |
| `POST` | `/api/polls/:id/close` | Owner | Close poll and broadcast `poll_closed` live |
| `DELETE` | `/api/polls/:id` | Owner | Delete poll, its votes, and Redis keys; broadcast `poll_deleted` |
| `POST` | `/api/polls/:id/vote` | Login required (default) | Validate & record vote, update Redis atomically, broadcast `vote_updated` |
| `GET` | `/api/polls/:id/events` | Optional | Server-Sent Events stream (`snapshot`, `vote_updated`, `poll_updated`, `poll_closed`, `poll_deleted`, `resync`) |

## Running Tests

### Backend unit tests
```bash
cd backend && go test -v ./...
```

### Backend integration tests (requires running MongoDB & Redis)
```bash
INTEGRATION_TESTS=1 MONGO_URI=mongodb://localhost:27017 REDIS_URL=redis://localhost:6379/1 \
  go test -v ./internal/server/...
```

### Frontend tests & build
```bash
cd frontend
npm test
npm run build
```

## Live Deployment

- **App:** https://pulsepoll-web-jj99.onrender.com
- **API:** https://pulsepoll-api-ml0e.onrender.com (`GET /api/health` → `{"status":"ok","mongo":"ok","redis":"ok"}`)
- **Hosting:** Render (Docker backend + static frontend) · MongoDB Atlas (M0) · Upstash Redis

## Public Deployment Guide

You can deploy the entire stack on free/low-cost tiers using **MongoDB Atlas** + **Upstash Redis** + **Render** (via the included [render.yaml](render.yaml)):

1. **MongoDB Atlas**: Create a cluster, allow network access from your backend host, copy the `mongodb+srv://...` connection string (`MONGO_URI`).
2. **Upstash Redis** (or Render Key Value): Create a Redis instance and copy the `rediss://...` URL (`REDIS_URL`).
3. **Backend (`pulsepoll-api`)**: Deploy `backend/` using its `Dockerfile`. Set:
   - `ENV=production`
   - `MONGO_URI=<atlas-uri>`
   - `MONGO_DB=pulsepoll`
   - `REDIS_URL=<upstash-rediss-uri>`
   - `JWT_SECRET=<32+ random chars>`
   - `VOTER_SECRET=<different 32+ random chars>`
   - `PUBLIC_APP_URL=https://your-frontend.example.com`
   - `CORS_ORIGINS=https://your-frontend.example.com`
   - `COOKIE_SECURE=true`
   - `COOKIE_SAMESITE=none` (use `lax` if reverse-proxied under the same domain!)
4. **Frontend (`pulsepoll-web`)**: Deploy `frontend/` as a static site (build command `npm install && npm run build`, publish dir `dist`, SPA rewrite `/* -> /index.html`). Set:
   - `VITE_API_BASE_URL=https://your-backend.example.com`
5. **Verify**:
   - `GET https://your-backend.example.com/api/health` returns `{"status":"ok","mongo":"ok","redis":"ok"}`.
   - Create a poll, open the share link in an incognito window, sign in as a voter, vote, and confirm the owner tab updates instantly without refreshing.

## Submission Checklist (GUVI Internship)

- [x] Push this repository to a **public GitHub repo** (ensure `.env` is not committed). — https://github.com/Mariakevin/pulsepoll
- [x] Deploy the frontend, backend, MongoDB, and Redis to a **working public HTTPS URL**. — https://pulsepoll-web-jj99.onrender.com
- [ ] Record the **mandatory 3–5 minute video** (unlisted YouTube or public Google Drive link) covering:
  - Demo: signup/login → create poll → copy/QR share → vote from a second browser/incognito (sign in as a voter) → live update without refresh.
  - Explain MongoDB vs Redis responsibilities.
  - Share the **one challenge that gave you the most trouble** and how you solved it.
  - Honestly state **which AI tools you used**, where they helped, and where they got in the way.
- [ ] Email the **GitHub repo link**, **live deployed link**, and **video link** to `devhiring@hclguvi.com`.

> **Interview prep reminder:** Make sure you understand every design decision in this repo—the auth cookie flow, MongoDB unique index `(poll_id, voter_key)`, the Redis Lua script and cold-cache hydration lock, how the multiplexed Pub/Sub Hub fans out SSE streams without opening one Redis connection per viewer, and why `WriteTimeout: 0` and `X-Accel-Buffering: no` matter for SSE.
