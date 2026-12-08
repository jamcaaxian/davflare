# v2 refactor — status and resume guide

2026-12-01: phase 5b done (87c580fe); v2.0.0 is released: merge `915291c` on `main` of
jamcaaxian/davflare, tag `v2.0.0`; v2.0.1 (extension fixes, local release flow) released the same day with
`npm run release` (merge `36f23e6`, Worker version b489fd5c); development continues on `develop`. 2026-12-08: the open follow-ups were worked through on `develop` in a cloud session (Node 26; deploy and release still run on the Mac, which holds the Cloudflare sign-in). They shipped as **v2.1.0** the same day (merge `d2cbf2b` on `main`, Worker version 1deac0f9; `release.sh` now fast-forwards `develop` to the release merge). This file is the single place to pick the work up again; delete it when the refactor is
merged.

- **Contract:** [`docs/architecture.md`](../architecture.md) (ground rules, layout, auth, R2 layout,
  frontend conventions, test helpers §3.9, extension points §4).
- **Decisions fixed by the user** (do not re-ask): keep every upstream feature (base locked at
  upstream 79d16fd, no more upstream pulls); metadata stays in R2; most modern auth; Workers + Static
  Assets on the paid plan; Tailwind + shadcn/ui on Base UI with the Luma style (`base-luma`); zero
  migration (existing bucket + env vars work as-is). Branch, CI and merge decisions were delegated.
- **Old implementation:** removed from the tree in phase 5b; read it at upstream `79d16fd` (`git show 79d16fd:functions/…`), see `docs/architecture.md`.

## Deployment (phased)

The user asked for a deploy after every phase so they can use the new version early.

- Worker `davflare` on https://davflare.jamcaa.com (custom domain, declared in `wrangler.jsonc`) and
  `*.jamcaa.workers.dev`; Workers paid. Bound to the production bucket `davflare-photo` (R2 buckets
  cannot be renamed). The old Pages project `davflare-gallery` was deleted on 2026-11-24.
- The Worker was first deployed as `davflare-photo`; the user renames it to `davflare` in the dashboard
  (keeps secrets, domain and cron). Do not deploy until that rename is confirmed, or a second Worker
  named `davflare` would be created.
- The project is now independent (repo `jamcaaxian/davflare`). `upstream` (fanchenggang/Davflare) is a
  fetch-only remote for occasional feature syncs or PRs back upstream.
- Deploy from the Mac: `npm run build && npx wrangler deploy` (the Linux session shell has macOS
  `node_modules`; run node tooling on the Mac through `mcp__computer__run_command`).
- Secrets are the user's to set (`npx wrangler secret put WEBDAV_USERNAME` / `WEBDAV_PASSWORD`, same
  values as Pages). Optional vars: `SITES_HOST`, `TRASH_RETENTION_DAYS` (dashboard; `keep_vars` is on).
- Moving the custom domain from Pages to the Worker is the user's call, later.

| Phase | Content | State |
| --- | --- | --- |
| 1 | All backends (files, uploads, archive, trash, WebDAV, shares, collect, image host, sites, passkeys, setup), file browser v0, uploads/downloads | deployed 2026-11-24 (version cf483325) |
| 2a | File browser (selection, marquee, 2-D keyboard, DnD, menus, grid/list/photo-wall views, search, recent) | deployed 2026-11-24 (version 775d37ed) |
| 2b | Media: immersive lightbox (zoom/swipe/filmstrip/EXIF, video, audio, PDF, text edit, Markdown, HEIC) + Photos timeline | deployed 2026-11-24 (version ac29fdc4); hotfixes ec92a014, f6a8dc13 (cross-request promise in `TtlCache` / share cookie key) |
| 3a | Sharing UI (share dialog + QR, shared links, collect requests, image host, quick paste, trash) | deployed 2026-11-24 (version 6a0fc8c4); trash folder flag + real retention b46cc5f1; paste in ⌘K + toast offsets 988da722; one-time EXIF backfill cccb97e8 |
| 3b | Settings UI (features, tokens/devices wizard, sessions, passkeys, WebDAV guides, integrations, storage & about), `/setup`, passkey sign-in | deployed 2026-11-24 (version 3eb53c9b); stale-build crash fix afebaaa4 (old tab opening a photo after a deploy) |
| 4a | MCP backend (`/mcp`, 25 tools, agents pull/push, protocol 2024-11-05…2025-11-25) + `/playground` | deployed 2026-11-24 (version 66d46c5c); e2e 232/232 |
| 4b | Sites UI (sites page, settings/delete, publish dialogs for all 8 kinds incl. staged dir/docs, zip deploy, file actions + ⌘K) | deployed 2026-11-24 (version c385c28c) |
| perf | Server-side thumbnails (Images binding, `POST /api/thumbs/generate`), edge-cached thumbnail reads | deployed 2026-11-24 (version 4c75a891) |
| 5a | Extension embed: `drive.js` loader + iframe app (`drive-frame.html`, `drive-app.js/css`), Basic auth from `chrome.storage`, blob media, login form | merged; web app deployed 2026-11-24 (version 33cf6a4a); extension built by `npm run build:extension` (not packaged) |
| fix | Transfers: progress dock (desktop) / bar above the tab bar (phones), 60 s stall watchdog, concentric 28 px ring; wrangler 4.169.1 | deployed 2026-12-01 (version a17f9636) |
| 5b | Docs + README (semi-independent, screenshots), vendor chunks, Prettier pass + format check in CI, links to jamcaaxian/davflare, `legacy/` removed, photo-index fix for copies | deployed 2026-12-01 (version 87c580fe) |
| v2.1.0 | Follow-up pass: signed file links (extension media streams), shares `target`, MCP read-only list / protocol header, bundle −13.5%, upload abort 499, fixes | released and deployed 2026-12-08 (version 1deac0f9) |

## Branches

| Branch | State |
| --- | --- |
| `main` | untouched since the fork (the old Pages project it deployed to is deleted). Never push to it during the refactor. |
| `refactor/v2` | phases 1–5a + perf + transfer fixes (HEAD f05e8b4 + docs). `tsc -b` clean, 812 tests, eslint 0 errors, `test:e2e` 232/232, litmus 104/104 (all five suites), `npm run build:extension` OK. |

No open slice branches or worktrees. Phase 5b (polish, docs, legacy removal) runs on `refactor/v2`.
The original per-slice briefs are in this file's previous version: `git show 787b8c4:docs/refactor/status.md`.

## How to resume

1. Read this file and `docs/architecture.md`; `git log --oneline refactor/v2 -5`; `git worktree list`.
2. Rules (user's): **one subagent at a time**, model by difficulty; deploy after every finished phase
   (pre-approved). Gate: checks (`npx tsc -b`, `npx eslint .`, `npx vitest run`,
   `LITMUS=0 bash scripts/run-e2e.sh` → 232/232) in one call and read the result; compare
   `npx wrangler --version` with `npm view wrangler version` in its own call (upgrade first if they
   differ); then `npm run build && npx wrangler deploy` in a separate call. Pushing git, DNS/zone or
   security settings, and paid services need asking. Reports in Chinese.
3. Phase 5b (on `refactor/v2`, can be split into slices):
   - bundle splitting (main chunk), `prettier --write` for `src/features/{files,media}/**`, the
     known follow-ups below;
   - docs: README, `docs/API.md` (MCP section, `/api/thumbs/generate`, sessions/passkeys/tokens),
     deploy guide (Pages → Workers: `wrangler secret put WEBDAV_USERNAME/WEBDAV_PASSWORD`, vars,
     custom domain, Images binding, `/setup` check), `docs/sites.md`, `docs/agents.md`,
     `extension/README.md` (drive build), architecture updates;
   - delete `legacy/` (its tests are ported; check nothing imports it);
   - CI: `.github/workflows/ci.yml` is already v2-shaped; running it needs a push — ask first.
4. Done 2026-12-01. Then (user's go-ahead 2026-12-01: "在合适的时机更新 jamcaaxian/davflare", as a semi-independent project):
   once 5b is done and the gate is green, merge every slice, rewrite the author/committer email of the
   unpushed commits (`origin/main..refactor/v2`) from the local iCloud address to
   `63292209+jamcaaxian@users.noreply.github.com` (backup ref first; the repo now commits with the
   noreply address; commits already on upstream are excluded with `^upstream/main`, so the history
   still meets upstream at 79d16fd — GitHub-signed commits would otherwise get new hashes), update `.git-blame-ignore-revs` to the rewritten hash of the Prettier commit, merge into `main`, push `main` and a `v2.0.0` tag to `jamcaaxian/davflare`
   (not a GitHub fork; public since 2026-12-01). README/docs present davflare as its own project with a
   "relationship to the original" section.
5. Done 2026-12-01 (`develop` pushed). After that release (user, 2026-12-01): create `develop` from the released `main` and push it; all
   further work happens on `develop`; `main` is only the official release branch (merge develop →
   main to release, deploy production from the release). GitHub's default branch stays `main`.

## Known follow-ups

- GitHub Actions is not used (the account's Actions are locked by a GitHub billing issue, even for
  this public repo; the user chose to work without it, 2026-12-01): `npm run check` is the gate before
  pushes, `npm run release -- X.Y.Z` releases (draft GitHub Release via `gh`, deploy via wrangler);
  `.github/workflows/ci.yml` only runs when started by hand.
- Embed: `drive-app.js` is ~5 MB (heic-to and other lazy deps inlined). Not automatable in the extension E2E: Chrome's host-permission prompt (pre-granted in the test copy) and a headed run on a busy Mac (input stalls when the window is covered).
- Sites: publish dialogs are covered by real flows and screenshots, not component tests.
- e2e on Linux: "oversized part = 413" answers 500 under `vite preview` (the local proxy, not the Worker); unit tests cover the 413, so a Linux run reads 231/232. The Mac run is 232/232.

Done on `develop` 2026-12-08 (the user: finish every open follow-up):

- A client that disconnects mid-upload is a client abort (499 `client_closed_request`, logged at info), not an unhandled 500.
- `GET /api/shares` returns each file share's `target` (stat facts, or `null` when the file is gone); the Shares page no longer asks `/api/stat` per card.
- MCP: read-only tokens see only `readOnlyHint` tools in `tools/list`; an unsupported `MCP-Protocol-Version` header is a 400 (`initialize` exempt, a missing header is fine); `trash_restore` outside a token root answers not-found.
- Sites: republishing a nav page no longer warns "will overwrite".
- Embed: `/playground` signs its MCP calls with the extension's credentials; a refused password in Settings no longer says "session expired" (the grey sign-in button after a refusal is only its hover colour).
- Settings: the phone section nav keeps the active section centred after a resize; only the exact route is marked current.
- Bundle: motion's features load lazily (`LazyMotion` + `m.*`), the ⌘K dialog loads on first open (prefetched when idle); first-load JS 424 → 367 kB gzip. ⌘K no longer shows "No results" above file matches.
- Embed media streams (the user chose server-signed links, 2026-12-08): `GET /api/file-link` (owner) signs a read-only `/webdav/{key}?exp=…&sig=…` link for one to two hours; `<video>`, `<audio>`, the PDF frame and video thumbnails in the extension use it with Range instead of whole-file blobs (older instances fall back to blobs). Checked in Chrome for Testing with the built extension: a 45 MB video had metadata in 61 ms and a seek fetched from byte 31 MB on; a 50 MB video got its thumbnail from a ranged read.
- Docs: API.md MCP section updated; agents.md, architecture §4.3 and `extension/README.md` (drive build) were already current.

## Speed (measured 2026-11-24)

- From a Guangzhou server: `davflare.jamcaa.com` lands on colo AMS, 223 ms RTT, 33% packet loss, TTFB
  0.6–4 s even for tiny files; `*.workers.dev` is blocked in mainland China. R2 bucket is APAC;
  HTTP/3 is on. Home ISPs may route differently (check `/cdn-cgi/trace` → `colo=`).
- Done: server thumbnails (no original download to build them), edge cache for thumbnails.
- Not done, on purpose: Smart Placement / Placement Hints — the Worker serves every asset through
  the ASSETS binding (`run_worker_first`), and placed Workers serve those assets from the placed
  colo, not the visitor's; low traffic would also keep Smart Placement at INSUFFICIENT_INVOCATIONS.
- The user chose code-level work only (no EdgeOne/ESA front, no proxy rules, no China Network).

## Environment notes

- Local Node 26.12.1; the v2 test stack runs without extra flags.
- `npx playwright` Chromium is installed in the user cache; `scripts/screenshots.ts` drives visual checks.
- Docker image `davflare-litmus:1` is built locally (litmus 0.13).
- Local R2 state lives in `.wrangler/state` (per worktree); delete it to reset.

## Suggested skills

`frontend-design`, `emil-design-eng`, `apple-design` (UI slices and polish); `improve-animations`
(motion pass); `code-review` and `post-change-reuse-review` (before merging slices); `tdd`
(MCP slice); `diagnosing-bugs` (integration failures).
