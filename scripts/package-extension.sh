#!/usr/bin/env bash
# Build the Chrome extension zip:
#   davflare-extension.zip — toolbar + in-shell settings + bookmark library + drive view
#
# Usage:
#   bash scripts/package-extension.sh [output-dir]
#   EXTENSION_VERSION=2.1.0 bash scripts/package-extension.sh [output-dir]
#
# EXTENSION_VERSION stamps the zipped manifest (the release workflow passes the tag); a pre-release
# suffix (2.1.0-beta.1) goes to `version_name`, because Chrome versions are 1–4 dot-separated numbers.
# The zip holds what Chrome loads — the README files and screenshots stay in the repository.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_ARG="${1:-$ROOT}"
mkdir -p "$OUT_ARG"
OUT="$(cd "$OUT_ARG" && pwd)"

DEFAULT_ZIP="$OUT/davflare-extension.zip"

test -f "$ROOT/extension/manifest.json"

# 网盘视图是 Web 端 React App 的 vite 构建产物,zip 前必须先构建
if [ ! -d "$ROOT/node_modules" ]; then
  echo "error: node_modules not found — run 'npm ci' first (drive view is bundled by vite)" >&2
  exit 1
fi
(cd "$ROOT" && npm run build:extension)
test -f "$ROOT/extension/drive/drive.js"

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
cp -R "$ROOT/extension/." "$STAGE/"
rm -rf "$STAGE/screenshots" "$STAGE"/README*.md
find "$STAGE" -name .DS_Store -delete

node -e '
const fs = require("fs");
const [file, version] = process.argv.slice(1);
const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
if (Object.prototype.hasOwnProperty.call(manifest, "chrome_url_overrides")) {
  console.error("extension/manifest.json must not contain chrome_url_overrides");
  process.exit(1);
}
if (Object.prototype.hasOwnProperty.call(manifest, "options_ui")) {
  console.error("extension/manifest.json must not contain options_ui (settings live in the shell page)");
  process.exit(1);
}
if (version) {
  const match = /^v?((?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){0,3})(?:[-+][0-9A-Za-z.+-]+)?$/.exec(version);
  if (!match) {
    console.error(`EXTENSION_VERSION "${version}" is not a Chrome extension version`);
    process.exit(1);
  }
  manifest.version = match[1];
  if (version.replace(/^v/, "") === match[1]) delete manifest.version_name;
  else manifest.version_name = version.replace(/^v/, "");
  fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + "\n");
}
console.log(`manifest version ${manifest.version}${manifest.version_name ? ` (${manifest.version_name})` : ""}`);
' "$STAGE/manifest.json" "${EXTENSION_VERSION:-}"

rm -f "$DEFAULT_ZIP"
(cd "$STAGE" && zip -q -r -X "$DEFAULT_ZIP" .)

echo "Wrote $DEFAULT_ZIP"
unzip -l "$DEFAULT_ZIP" | tail -1
