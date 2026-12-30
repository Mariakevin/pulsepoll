# Live Polling Tool - Implementation Plan

## 1. Goal

Build a public live polling application from the PDF requirements:

1. A registered user signs up or logs in.
2. The user creates a poll and receives a shareable link.
3. Anyone with the link can vote, subject to a reasonable duplicate-vote rule.
4. Poll results update for every viewer in real time without refreshing.
5. The application is deployed publicly with a working frontend, backend, MongoDB, and Redis.

## 2. Required Stack

- Frontend: React
- Backend: Go with Gin
- Database: MongoDB
- Realtime/data cache: Redis
- Recommended realtime transport: WebSocket or Server-Sent Events

## 3. Proposed Repository Layout

```text
/frontend
  /src
    /api
    /components
    /pages
    /hooks
    /types
  package.json
/backend
  /cmd/server
  /internal
    /config
    /auth
    /poll
    /vote
    /realtime
    /storage
  /migrations-or-seed (if needed)
  go.mod
README.md
.env.example
```

Keep frontend and backend concerns separated. Avoid putting business logic in React components or putting UI code in Go packages.

## 4. Core Features

### Authentication

- Signup and login pages.
- Passwords hashed with bcrypt or Argon2.
- Short-lived JWT or signed session cookie.
- Protected endpoints for poll creation, editing, closing, and deletion.
- Verify ownership for every poll-management action.
- Do not store plaintext passwords or expose password fields in API responses.

### Poll Management

- Create a poll with:
  - Required question
  - Two to six options
  - Optional description
  - Optional closing date
- Generate a stable public share link.
- List polls created by the logged-in user.
- Allow owners to view status and close or delete their polls.
- Return clear validation errors with HTTP 400 or 422 status codes.

### Voting

- Public voting endpoint.
- Validate poll existence, poll status, option ID, and closing time.
- Prevent duplicate votes using signed session identity and Redis-backed rate or duplicate tracking.
- Persist an immutable vote record in MongoDB.
- Use one backend vote operation to update the MongoDB record and Redis state consistently.
- Return the latest result snapshot after a successful vote.

### Live Results

- Redis is responsible for:
  - Cached poll result counts
  - Atomic vote increments
  - Duplicate-vote or active-user tracking
  - Publishing vote events through Pub/Sub or Redis Streams
- MongoDB is responsible for durable polls and vote records.
- Gin exposes a realtime endpoint that subscribes to Redis events.
- React opens one live connection per viewed poll and updates local results from events.
- On initial page load, fetch MongoDB-backed poll details and the Redis cache snapshot.
- Reconnect automatically after realtime connection loss.

## 5. Data Design

### MongoDB Poll Collection

```text
_id
owner_id
question
description
options: [{ id, text }]
status: draft|open|closed
expires_at
created_at
updated_at
```

### MongoDB Vote Collection

```text
_id
poll_id
option_id
voter_key
created_at
```

- Create a unique index on `(poll_id, voter_key)` if signed-session-based duplicate voting is required.
- Create supporting indexes on `poll_id`, `owner_id`, and `created_at`.

### Redis Keys

```text
poll:{poll_id}:counts -> hash of option_id -> count
poll:{poll_id}:voters -> set of anonymous voter/session keys
poll:{poll_id}:published -> atomic publish marker when needed
ratelimit:{identity} -> rate-limit counter with expiry
channel:poll:{poll_id} -> realtime Pub/Sub channel
```

Redis keys should include TTLs where appropriate. MongoDB remains the durable source of truth.

## 6. API Plan

Authentication:

- `POST /api/auth/signup`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/me`

Polls:

- `GET /api/polls`
- `POST /api/polls`
- `GET /api/polls/:id`
- `PATCH /api/polls/:id`
- `POST /api/polls/:id/close`
- `DELETE /api/polls/:id`
- `POST /api/polls/:id/vote`

Realtime:

- `GET /api/polls/:id/events`

The exact realtime transport can be WebSocket or SSE. SSE is simpler for one-way live result updates, but WebSockets are also suitable.

## 7. Frontend Pages

- Landing page
- Login page
- Signup page
- Dashboard: user's polls
- Create poll page
- Public poll and results page
- Not found and closed-poll states

UI requirements:

- Responsive layout
- Clear success, error, loading, and empty states
- Option selection before voting
- Poll URL copy/share action
- Live result bars or charts
- Last-updated or connection-status indicator
- Disable voting after close or duplicate submission

## 8. Backend Structure

- `config`: environment configuration and required-variable validation
- `auth`: passwords, tokens/cookies, middleware
- `poll`: poll models, validation, handlers, and service logic
- `vote`: vote validation, duplicate checks, MongoDB writes
- `realtime`: Redis Pub/Sub integration and event hub
- `storage`: MongoDB and Redis clients
- `middleware`: auth, CORS, logging, recovery, and request limits

Use services rather than putting database and Redis operations directly in route handlers. Keep request, response, and domain models explicit.

## 9. Implementation Phases

### Phase 1: Project Setup

- Initialize React application.
- Initialize Go module with Gin.
- Configure MongoDB and Redis locally with Docker Compose.
- Add environment-variable examples.
- Add basic health endpoints.
- Establish CORS and shared API conventions.

### Phase 2: Authentication

- Implement users collection and password hashing.
- Implement signup, login, logout, and current-user endpoints.
- Add protected-route middleware.
- Build React auth pages and session handling.

### Phase 3: Poll CRUD

- Implement backend validation and owner authorization.
- Implement poll creation, reading, listing, closing, and deletion.
- Build dashboard and create-poll UI.
- Test owner-only behavior.

### Phase 4: Voting and Redis

- Implement vote validation and duplicate protection.
- Implement Redis atomic counters and MongoDB vote persistence.
- Add Redis publish events after successful votes.
- Build the public poll page and vote interaction.

### Phase 5: Realtime Results

- Implement Gin realtime endpoint.
- Subscribe to Redis poll channels.
- Add reconnection behavior in React.
- Load initial Redis/MongoDB state before attaching live updates.
- Verify multiple browser sessions receive updates immediately.

### Phase 6: UX and Edge Cases

- Handle closed and expired polls.
- Add loading, empty, 404, and error states.
- Prevent repeated submissions.
- Add input limits and rate limiting.
- Improve accessibility and responsive behavior.

### Phase 7: Testing

- Add Go unit tests for validation and authorization.
- Add Go integration tests for MongoDB/Redis operations where practical.
- Add React tests for the main poll creation and voting flows.
- Run concurrent vote tests to verify counters and duplicate protection.
- Run a short multi-tab/browser test to verify live updates.

### Phase 8: Deployment

- Deploy MongoDB and Redis using hosted services or containers.
- Deploy Gin to a reachable public host.
- Deploy React to a public static host or reverse-proxy it with the backend.
- Configure HTTPS, secure cookies, CORS origins, and environment secrets.
- Verify deployment health and the full create/share/vote/live-flow.

## 10. Security and Validation

- Validate every backend payload, path ID, and authenticated identity.
- Set question and option length limits.
- Reject unknown options and duplicate options.
- Require 2 to 6 non-empty options.
- Restrict poll management to the poll owner.
- Add request body limits and rate limiting.
- Add CORS allowlisting.
- Use secure, HTTP-only, SameSite cookies if using cookie auth.
- Escape and normalize user-facing text.
- Never expose MongoDB/Redis credentials or internal keys.
- Avoid trusting client-side vote totals.

## 11. Deployment Checklist

- Public backend URL
- Public frontend URL
- HTTPS configured
- MongoDB hosted and reachable
- Redis hosted and reachable
- Environment variables set in hosting services
- Database indexes created
- Realtime connection works across public HTTPS
- CORS configured for the production frontend origin
- Health endpoint responds successfully

## 12. Video and Submission Checklist

- Record a 3–5 minute unlisted YouTube or public Google Drive video.
- Demonstrate signup/login.
- Demonstrate creating a poll.
- Demonstrate copying and opening the public link.
- Demonstrate voting from a second browser/session.
- Show results updating live without refresh.
- Explain MongoDB and Redis responsibilities.
- Explain the hardest challenge and how it was solved.
- Clearly state how AI tools were used and where they helped or got in the way.
- Publish the GitHub repository publicly.
- Publish the live deployed link.
- Email the GitHub repo, live link, and video to `devhiring@hclguvi.com`.

## 13. Recommended Scope

### Must Finish

- Signup/login
- Protected poll creation
- Public share link
- MongoDB persistence
- Redis counters and duplicate protection
- Redis-driven live updates
- Responsive React UI
- Public deployment

### Sensible Extras

- Poll close date
- Copy-link button
- QR code for the poll link
- Anonymous or signed-session duplicate voting
- Poll pause/close controls
- Result privacy toggle
- Rate limiting
- Accessible result chart

Do not expand the scope enough to put the core live flow or deployment at risk.

## 14. Definition of Done

- A new user can register and log in.
- A logged-in user can create and manage a poll.
- The public URL works in an incognito or separate browser session.
- A vote is validated by Gin, counted atomically in Redis, published live, and persisted in MongoDB.
- Two or more viewers receive the update without refreshing.
- A reopened or closed poll behaves correctly.
- The application is reachable over HTTPS.
- The public GitHub repository has setup and deployment documentation.
- The 3–5 minute submission video is completed.

## 15. Important Interview Reminder

Understand every component and design choice in this plan. Be ready to explain the authentication flow, MongoDB schema, Redis keys and Pub/Sub behavior, realtime transport, duplicate-vote strategy, failure handling, and deployment setup. AI tools are acceptable, but the implementation must be something the candidate can explain in detail.
