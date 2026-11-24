# v2 refactor — status and resume guide

Paused on 2026-11-07 at the user's request. This file is the single place to pick the work up again;
delete it when the refactor is merged.

- **Contract:** [`docs/architecture.md`](../architecture.md) (ground rules, layout, auth, R2 layout,
  frontend conventions, test helpers §3.9, extension points §4).
- **Decisions fixed by the user** (do not re-ask): keep every upstream feature (base locked at
  upstream 79d16fd, no more upstream pulls); metadata stays in R2; most modern auth; Workers + Static
  Assets on the paid plan; Tailwind + shadcn/ui on Base UI with the Luma style (`base-luma`); zero
  migration (existing bucket + env vars work as-is). Branch, CI and merge decisions were delegated.
- **Old implementation:** `legacy/` (reference only; delete at the end).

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
| 5a | Extension embed (`extension/drive/drive.js`) | in progress (`slice/embed`) |
| 5b | Polish, bundle splitting, docs, remove `legacy/`, CI | |

## Branches

| Branch | State |
| --- | --- |
| `main` | untouched; Git-connected to the old Pages project. Never push to it during the refactor. |
| `refactor/v2` | phases 1–4b + perf merged (HEAD cc728e0 + docs). `tsc -b` clean, 780 tests, eslint 0 errors, `test:e2e` 232/232, litmus 104/104 (all five suites). |
| `slice/embed` | phase 5a in progress (worktree `.claude/worktrees/slice-embed`) |

Phase 5b (polish, docs, legacy removal) runs on `refactor/v2` directly.
The original per-slice briefs are in this file's previous version: `git show 787b8c4:docs/refactor/status.md`.

## How to resume

1. Read this file and `docs/architecture.md`. `git log --oneline refactor/v2 -5`; check each worktree
   with `git -C .claude/worktrees/<agent> log --oneline f3586e4..HEAD`.
2. Finish the slices. Same Claude session: resume each agent with SendMessage to its agent id (the
   suffix of the worktree name, e.g. `ad64c46eaa0cabe10`). New session: spawn one agent per unfinished
   slice, told to work inside its existing worktree (`.claude/worktrees/agent-…`, symlinked
   `node_modules`, copied `.dev.vars`) from the branch HEAD, with the slice scope above.
   **Run one subagent at a time** (user's instruction); pick the model by difficulty.
3. Merge into `refactor/v2` one branch at a time, backend first: files → webdav → sharing → sites →
   settings → media → transfers → browser. After each merge: `npx tsc -b && npx vitest run && npx eslint .`.
   Expect small conflicts in `shared/api/index.ts` and feature registries.
4. Wave 2b — MCP + agents (`worker/mcp/**`, `services/agents`): JSON-RPC over POST `/mcp`, the 25
   legacy tools calling services directly (no fake Requests), owner sessions allowed (playground),
   batch requests, newer protocol versions, tool annotations; port legacy MCP tests.
5. Wave 3 — integration and polish: extension embed (`src/embed/extension.tsx` +
   `vite.extension.config.ts` → `extension/drive/drive.js`, `window.DavflareDrive.mount/reload`,
   credentials in `chrome.storage.local` `davUsername`/`davPassword`, Basic auth + blob media in embed
   mode); full `npm run test:e2e` (232 assertions) and litmus; Playwright UI flows and screenshots;
   design polish pass; bundle splitting (main chunk ~830 kB); README + `docs/API.md` + deploy guide
   (Pages → Workers: `wrangler secret put WEBDAV_USERNAME/WEBDAV_PASSWORD`, vars, move custom domains,
   `/setup` check); delete `legacy/`; CI green.
6. Ask the user before pushing, deploying, or moving domains.

## Known follow-ups

- Formatting: `src/features/files/**` (49 files) and `src/features/media/**` are not Prettier-formatted; run `prettier --write` in the polish pass.
- Embed mode: media/image preview through Basic auth + blobs.
- Settings: the phone section nav scrolls the active section into view on load, not after a resize.
- MCP: `trash_restore` outside a token root answers the service's "无权还原该项目" instead of not-found; `MCP-Protocol-Version` is not validated; read-only tokens still list write tools.
- Docs (phase 5): API.md MCP section (session/Basic auth, batches, protocol versions, structuredContent, annotations, read-only/root rules, 413, `publish_site` semantics, upload content types, `/playground`), agents.md (pull 8 MiB inline cap, push validates first), architecture.md §4.3 (`/playground` owner).
- Tests: one SettingsPage test flaked once under full-suite load.
- Sites: republishing a nav page always warns "will overwrite" (the server reports nav sites as static); publish dialogs are covered by real flows and screenshots, not component tests.
- Bundle splitting (heic-to 3.2 MB is already lazy; main chunk still large).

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
