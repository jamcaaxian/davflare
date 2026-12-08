#!/bin/bash
# API contract regression: build → run the production bundle in workerd (vite preview, local R2)
# → scripts/api-e2e.sh → optional litmus → clean up.
#
#   npm run test:e2e
#   SKIP_BUILD=1 npm run test:e2e      # reuse dist/
#   LITMUS=0 npm run test:e2e          # skip the WebDAV litmus pass
#
# Env (optional): PORT (default 8787), WEBDAV_USER / WEBDAV_PASS, SITES_HOST.
set -eu
cd "$(dirname "$0")/.."

PORT="${PORT:-8787}"
BASE="http://127.0.0.1:$PORT"
WEBDAV_USER="${WEBDAV_USER:-admin}"
WEBDAV_PASS="${WEBDAV_PASS:-fd-e2e-pass}"
SITES_HOST="${SITES_HOST:-sites.e2e.test}"

# .dev.vars is local-only (gitignored); create a default one and let it win.
if [ ! -f .dev.vars ]; then
  printf 'WEBDAV_USERNAME=%s\nWEBDAV_PASSWORD=%s\nSITES_HOST=%s\n' "$WEBDAV_USER" "$WEBDAV_PASS" "$SITES_HOST" > .dev.vars
  echo "created .dev.vars (user ${WEBDAV_USER})"
fi
read_var() { grep -E "^$1=" .dev.vars | head -1 | cut -d= -f2- || true; }
[ -n "$(read_var WEBDAV_USERNAME)" ] && WEBDAV_USER="$(read_var WEBDAV_USERNAME)"
[ -n "$(read_var WEBDAV_PASSWORD)" ] && WEBDAV_PASS="$(read_var WEBDAV_PASSWORD)"
if [ -z "$(read_var SITES_HOST)" ]; then printf 'SITES_HOST=%s\n' "$SITES_HOST" >> .dev.vars; fi
SITES_HOST="$(read_var SITES_HOST)"

if [ "${SKIP_BUILD:-0}" != "1" ] || [ ! -d dist/worker ]; then
  echo "== build =="
  npm run build
fi

LOG="$(mktemp "${TMPDIR:-/tmp}/davflare-e2e.XXXXXX")"
echo "== start worker (vite preview, port ${PORT}, log ${LOG}) =="
# The local binary, not npx: killing npx can leave vite and workerd running after a failed run.
./node_modules/.bin/vite preview --port "$PORT" --strictPort --host 127.0.0.1 >"$LOG" 2>&1 &
SERVER_PID=$!
cleanup() {
  pkill -TERM -P "$SERVER_PID" 2>/dev/null || true
  kill "$SERVER_PID" 2>/dev/null || true
  wait "$SERVER_PID" 2>/dev/null || true
  rm -f "$LOG"
}
trap cleanup EXIT

READY=0
for _ in $(seq 1 90); do
  if curl -s --noproxy '*' -o /dev/null --max-time 2 "$BASE/api/auth/me"; then READY=1; break; fi
  sleep 1
done
if [ "$READY" != "1" ]; then
  echo "worker not ready after 90 s; log tail:"; tail -40 "$LOG" || true; exit 1
fi

echo "== api-e2e.sh =="
BASE="$BASE" WEBDAV_USER="$WEBDAV_USER" WEBDAV_PASS="$WEBDAV_PASS" SITES_HOST="$SITES_HOST" bash scripts/api-e2e.sh

if [ "${LITMUS:-1}" = "1" ]; then
  BASE="$BASE" WEBDAV_USER="$WEBDAV_USER" WEBDAV_PASS="$WEBDAV_PASS" bash scripts/litmus.sh
fi
