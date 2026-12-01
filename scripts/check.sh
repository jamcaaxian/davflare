#!/usr/bin/env bash
# The full gate, run on this machine (GitHub Actions is not needed):
# typecheck, lint, format, unit tests, build + API e2e (+ the WebDAV litmus when Docker is running),
# the CLI's tests and the extension package. Run it before pushing; `npm run release` runs it too.
#
#   npm run check
#   LITMUS=0 npm run check      # skip the WebDAV litmus pass
#   LITMUS=1 npm run check      # require it (fails without Docker)
set -euo pipefail
cd "$(dirname "$0")/.."

step() { printf '\n== %s\n' "$1"; }

if [ -z "${LITMUS:-}" ]; then
  if docker info >/dev/null 2>&1; then
    LITMUS=1
  else
    LITMUS=0
    echo "note: Docker is not running — the WebDAV litmus pass is skipped"
  fi
fi

step "typecheck"
npx tsc -b
step "lint"
npx eslint .
step "format"
npx prettier --check .
step "unit tests"
npx vitest run
step "build + API e2e$([ "$LITMUS" = 1 ] && echo " + WebDAV litmus")"
LITMUS="$LITMUS" bash scripts/run-e2e.sh
step "CLI"
(cd cli && { [ -d node_modules ] || npm ci; } && npm test)
step "extension package"
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT
bash scripts/package-extension.sh "$OUT" | tail -2

printf '\nAll checks passed.\n'
