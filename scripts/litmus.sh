#!/bin/bash
# Run the litmus WebDAV compliance suite against an already running server.
# Uses a local `litmus` binary when present, otherwise a cached Docker image (works on macOS too).
#
#   BASE=http://127.0.0.1:8787 WEBDAV_USER=admin WEBDAV_PASS=… bash scripts/litmus.sh
#   TESTS="basic copymove props locks http"   # default: the suites expected to pass 100%
set -eu

BASE="${BASE:-http://127.0.0.1:8787}"
WEBDAV_USER="${WEBDAV_USER:-admin}"
WEBDAV_PASS="${WEBDAV_PASS:-admin}"
TESTS="${TESTS:-basic copymove props}"
IMAGE="davflare-litmus:1"

echo "== litmus TESTS='${TESTS}' =="
set +e
if command -v litmus >/dev/null 2>&1; then
  WORK="$(mktemp -d)"
  (cd "$WORK" && TESTS="$TESTS" litmus "$BASE/webdav/" "$WEBDAV_USER" "$WEBDAV_PASS")
  STATUS=$?
  rm -rf "$WORK"
elif command -v docker >/dev/null 2>&1; then
  if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
    printf 'FROM debian:stable-slim\nRUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq litmus && rm -rf /var/lib/apt/lists/*\nWORKDIR /work\n' \
      | docker build -q -t "$IMAGE" - >/dev/null
  fi
  # Reach the host's loopback from the container.
  URL="$(printf '%s' "$BASE" | sed -E 's#//(127\.0\.0\.1|localhost)#//host.docker.internal#')/webdav/"
  docker run --rm --add-host=host.docker.internal:host-gateway -e TESTS="$TESTS" "$IMAGE" \
    litmus "$URL" "$WEBDAV_USER" "$WEBDAV_PASS"
  STATUS=$?
else
  echo "litmus needs either a local litmus binary or Docker"; exit 1
fi
set -e

curl -s --noproxy '*' -o /dev/null -u "$WEBDAV_USER:$WEBDAV_PASS" -X DELETE "$BASE/webdav/litmus/" || true
if [ "$STATUS" != "0" ]; then echo "litmus failed ($STATUS)"; exit "$STATUS"; fi
echo "== litmus OK =="
