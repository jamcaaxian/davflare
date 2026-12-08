#!/usr/bin/env bash
# Release from this machine (no GitHub Actions):
#
#   npm run release -- 2.0.1
#   DRY_RUN=1 npm run release -- 2.0.1    # checks, gate and package only; changes nothing
#   SKIP_DEPLOY=1 npm run release -- 2.0.1
#
# On a clean `develop` that matches origin:
#   1. sets the version (package.json, package-lock.json, extension/manifest.json) and commits it;
#   2. runs the full gate (scripts/check.sh) and packages the extension for the tag;
#   3. merges develop into main (--no-ff), tags vX.Y.Z and fast-forwards develop to that merge;
#   4. pushes develop, main and the tag together;
#   5. creates a draft GitHub Release with davflare-extension-vX.Y.Z.zip (gh, not Actions);
#   6. deploys the release to Cloudflare (npm run deploy; same tree as main), unless SKIP_DEPLOY=1.
# It ends back on develop. Review the draft's notes on GitHub, then publish it.
set -euo pipefail
cd "$(dirname "$0")/.."

die() {
  echo "release: $*" >&2
  exit 1
}
step() { printf '\n== %s\n' "$1"; }

VERSION="${1:-}"
VERSION="${VERSION#v}"
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$ ]] ||
  die "usage: npm run release -- X.Y.Z"
TAG="v$VERSION"
DRY_RUN="${DRY_RUN:-0}"

step "preconditions"
[ "$(git branch --show-current)" = develop ] || die "run it on develop"
[ -z "$(git status --porcelain)" ] || die "the working tree is not clean"
git fetch -q origin
[ "$(git rev-parse develop)" = "$(git rev-parse origin/develop)" ] ||
  die "develop differs from origin/develop (pull or push first)"
git merge-base --is-ancestor origin/main develop ||
  die "main has commits that develop lacks (merge main into develop first)"
if git rev-parse -q --verify "refs/tags/$TAG" >/dev/null ||
  git ls-remote --exit-code --tags origin "refs/tags/$TAG" >/dev/null; then
  die "$TAG already exists"
fi
REPO="$(git remote get-url origin | sed -E 's#^(https://github\.com/|git@github\.com:)##; s#\.git$##')"
gh auth status >/dev/null 2>&1 || die "gh is not signed in"
if [ "${SKIP_DEPLOY:-0}" != 1 ]; then
  LOCAL_WRANGLER="$(npx wrangler --version 2>/dev/null | tail -1)"
  LATEST_WRANGLER="$(npm view wrangler version 2>/dev/null)"
  [ "$LOCAL_WRANGLER" = "$LATEST_WRANGLER" ] ||
    die "wrangler $LOCAL_WRANGLER is not the latest ($LATEST_WRANGLER): npm install -D wrangler@latest first"
fi
echo "releasing $TAG of $REPO from $(git rev-parse --short develop)"

CURRENT="$(node -p 'require("./package.json").version')"
if [ "$CURRENT" != "$VERSION" ]; then
  if [ "$DRY_RUN" = 1 ]; then
    echo "would set the version $CURRENT → $VERSION"
  else
    step "version $CURRENT → $VERSION"
    npm version "$VERSION" --no-git-tag-version >/dev/null
    # Chrome versions are numbers only; a pre-release suffix is stamped into the zip as version_name.
    node -e '
      const fs = require("fs")
      const file = "extension/manifest.json"
      const text = fs.readFileSync(file, "utf8")
      const next = text.replace(/("version"\s*:\s*")[^"]*(")/, `$1${process.argv[1]}$2`)
      if (next === text && !text.includes(`"${process.argv[1]}"`)) throw new Error("manifest version not found")
      fs.writeFileSync(file, next)
    ' "${VERSION%%-*}"
    git add package.json package-lock.json extension/manifest.json
    git commit -q -m "chore: version $VERSION"
  fi
fi

step "gate"
bash scripts/check.sh

step "extension package"
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"; [ "$(git branch --show-current)" = develop ] || git checkout -q develop' EXIT
EXTENSION_VERSION="$TAG" bash scripts/package-extension.sh "$OUT" | tail -2
ZIP="$OUT/davflare-extension-$TAG.zip"
mv "$OUT/davflare-extension.zip" "$ZIP"

if [ "$DRY_RUN" = 1 ]; then
  printf '\nDry run passed: would merge develop into main, tag %s, push, draft the release and deploy.\n' "$TAG"
  exit 0
fi

step "merge into main and tag"
git checkout -q main
git merge -q --ff-only origin/main
git merge -q --no-ff develop -m "release: $TAG"
git checkout -q develop
# main already sits in develop's history, so the release tree is exactly the gated one.
[ "$(git rev-parse "main^{tree}")" = "$(git rev-parse "develop^{tree}")" ] ||
  die "the merge into main differs from develop; inspect main before pushing"
git tag -a "$TAG" -m "Davflare $TAG" main
# Bring develop up to the release merge, so the next release finds main inside develop's history.
git merge -q --ff-only main

step "push"
git push --atomic origin develop main "refs/tags/$TAG"

step "draft GitHub Release"
gh release create "$TAG" "$ZIP" -R "$REPO" --draft --verify-tag \
  --title "Davflare $TAG" --generate-notes

if [ "${SKIP_DEPLOY:-0}" != 1 ]; then
  step "deploy $TAG"
  npm run deploy
fi

printf '\nReleased %s. Publish the draft at https://github.com/%s/releases when the notes read right.\n' "$TAG" "$REPO"
