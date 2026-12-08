#!/bin/bash
# Build, boot the Worker locally and run litmus only (see scripts/litmus.sh).
#   npm run test:litmus            SKIP_BUILD=1 npm run test:litmus
set -eu
cd "$(dirname "$0")/.."
PORT="${PORT:-8787}"
BASE="http://127.0.0.1:$PORT"
[ -f .dev.vars ] || printf 'WEBDAV_USERNAME=admin\nWEBDAV_PASSWORD=fd-litmus-pass\n' > .dev.vars
WEBDAV_USER="$(grep -E '^WEBDAV_USERNAME=' .dev.vars | cut -d= -f2-)"
WEBDAV_PASS="$(grep -E '^WEBDAV_PASSWORD=' .dev.vars | cut -d= -f2-)"
if [ "${SKIP_BUILD:-0}" != "1" ] || [ ! -d dist/worker ]; then npm run build; fi
LOG="$(mktemp "${TMPDIR:-/tmp}/davflare-litmus.XXXXXX")"
./node_modules/.bin/vite preview --port "$PORT" --strictPort --host 127.0.0.1 >"$LOG" 2>&1 &
PID=$!
trap 'pkill -TERM -P $PID 2>/dev/null || true; kill $PID 2>/dev/null || true; wait $PID 2>/dev/null || true; rm -f "$LOG"' EXIT
for _ in $(seq 1 90); do curl -s -o /dev/null --max-time 2 "$BASE/api/auth/me" && break; sleep 1; done
BASE="$BASE" WEBDAV_USER="$WEBDAV_USER" WEBDAV_PASS="$WEBDAV_PASS" bash scripts/litmus.sh
