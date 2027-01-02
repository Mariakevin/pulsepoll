#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${1:-http://localhost:3000}"
TMP_OWNER=$(mktemp)
TMP_VOTER=$(mktemp)
TMP_SSE=$(mktemp)
trap 'rm -f "$TMP_OWNER" "$TMP_VOTER" "$TMP_SSE"' EXIT

echo "1. Checking /api/health (with retries for cold starts)..."
HEALTH=""
for attempt in 1 2 3 4 5 6 7 8 9 10; do
  if HEALTH=$(curl -sf --connect-timeout 10 --max-time 30 "${BASE_URL}/api/health" 2>/dev/null); then
    break
  fi
  echo "   attempt ${attempt} failed; waiting 3s..."
  sleep 3
done
test -n "$HEALTH"
echo "   $HEALTH"

EMAIL="smoke_$(date +%s)@example.com"
echo "2. Signing up owner (${EMAIL})..."
curl -sf -c "$TMP_OWNER" -X POST "${BASE_URL}/api/auth/signup" \
  -H "Content-Type: application/json" \
  -d "{\"name\":\"Smoke Tester\",\"email\":\"${EMAIL}\",\"password\":\"smoke-password-123\"}" > /dev/null

echo "3. Creating poll..."
POLL_JSON=$(curl -sf -b "$TMP_OWNER" -X POST "${BASE_URL}/api/polls" \
  -H "Content-Type: application/json" \
  -d '{"question":"Smoke test live poll?","options":["Yes, live!","Not yet"]}')
POLL_ID=$(python3 -c 'import json,sys; print(json.load(sys.stdin)["poll"]["id"])' <<< "$POLL_JSON")
echo "   Created poll ID: ${POLL_ID}"

echo "4. Opening SSE listener..."
timeout 8 curl -sN --max-time 8 "${BASE_URL}/api/polls/${POLL_ID}/events" > "$TMP_SSE" &
SSE_PID=$!
for attempt in 1 2 3 4 5; do
  grep -q "event: snapshot" "$TMP_SSE" 2>/dev/null && break
  sleep 1
done

echo "5. Verifying anonymous vote is rejected..."
ANON_STATUS=$(curl -s -o /dev/null -w "%{http_code}" \
  -X POST "${BASE_URL}/api/polls/${POLL_ID}/vote" \
  -H "Content-Type: application/json" \
  -d '{"option_id":"opt_1"}')
test "$ANON_STATUS" -eq 401
echo "   Anonymous vote rejected (HTTP 401)"

VOTER_EMAIL="smoke_voter_$(date +%s)@example.com"
curl -sf -c "$TMP_VOTER" -X POST "${BASE_URL}/api/auth/signup" \
  -H "Content-Type: application/json" \
  -d "{\"name\":\"Smoke Voter\",\"email\":\"${VOTER_EMAIL}\",\"password\":\"smoke-password-123\"}" > /dev/null

echo "5b. Casting authenticated vote..."
VOTE_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -b "$TMP_VOTER" \
  -X POST "${BASE_URL}/api/polls/${POLL_ID}/vote" \
  -H "Content-Type: application/json" \
  -d '{"option_id":"opt_1"}')
test "$VOTE_STATUS" -eq 200
echo "   Vote accepted (HTTP 200)"

echo "6. Verifying duplicate vote is rejected..."
DUP_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -b "$TMP_VOTER" \
  -X POST "${BASE_URL}/api/polls/${POLL_ID}/vote" \
  -H "Content-Type: application/json" \
  -d '{"option_id":"opt_2"}')
test "$DUP_STATUS" -eq 409
echo "   Duplicate rejected (HTTP 409)"

wait "$SSE_PID" || true
echo "7. Checking SSE output..."
grep -q "event: snapshot" "$TMP_SSE"
grep -q "event: vote_updated" "$TMP_SSE"
echo "   Received both snapshot and vote_updated SSE events!"

echo "8. Closing poll..."
curl -sf -b "$TMP_OWNER" -X POST "${BASE_URL}/api/polls/${POLL_ID}/close" > /dev/null

echo "9. Verifying vote on closed poll is rejected..."
CLOSED_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -b "$TMP_VOTER" \
  -X POST "${BASE_URL}/api/polls/${POLL_ID}/vote" \
  -H "Content-Type: application/json" \
  -d '{"option_id":"opt_1"}')
test "$CLOSED_STATUS" -eq 409
echo "   Closed poll vote rejected (HTTP 409)"

echo "10. Cleaning up smoke-test poll..."
curl -sf -b "$TMP_OWNER" -X DELETE "${BASE_URL}/api/polls/${POLL_ID}" > /dev/null
echo "ALL SMOKE CHECKS PASSED!"
