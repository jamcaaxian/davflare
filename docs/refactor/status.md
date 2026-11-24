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

## Branches

| Branch | State |
| --- | --- |
| `main` | untouched; still the old Cloudflare Pages deploy. Never pushed to during the refactor. |
| `sync-upstream` | upstream 79d16fd merged (f15053f). Base of the refactor. |
| `refactor/v2` | foundation + wave 1 + core services (HEAD 0bb1df5). All checks green: `npx tsc -b`, `npx vitest run` (156 tests), `npx eslint .`, `npx vite build`. |
| `worktree-agent-*` (8) | wave 2 slices, one per worktree under `.claude/worktrees/` (gitignored). Not merged yet. |

Nothing has been pushed or deployed.

## Done

- Wave 0 — foundation: Workers + Static Assets (`wrangler.jsonc`), Vite 8 + `@cloudflare/vite-plugin`,
  React 19, Tailwind v4, shadcn `base-luma` components, split tsconfigs, Vitest 5 projects
  (worker via `@cloudflare/vitest-plugin`, web via jsdom), CI rewrite, e2e/litmus scripts
  (`scripts/run-e2e.sh`, `scripts/litmus.sh` uses Docker image `davflare-litmus:1`).
- Wave 1A — backend core + contracts: `shared/` (paths, constants, API DTOs), `worker/core/`
  (storage, http, auth: sessions/tokens/principal/guards/CSRF, flags, rate limits), host dispatch,
  routes auth/config/keys/list/stat/usage, placeholders for every other domain.
- Wave 1B — frontend core: Luma design system with brand tokens, app shell (sidebar, top bar,
  mobile tab bar, command palette), router + legacy URL redirects, typed i18n, API client, login,
  file browser v0, extension points (file-action registry, command registry, feature stubs).
- Core services on `refactor/v2`: `worker/services/uploads` (streaming puts, chunked unknown-length
  streams, multipart) and `worker/services/trash` (`softDelete`, record-first crash safety).

## Wave 2 slices (paused)

Each slice owns the files listed in its row; full original briefs are summarised under "Slice scope".

| Slice | Branch (HEAD) | Progress when paused | Remaining |
| --- | --- | --- | --- |
| WebDAV | `worktree-agent-ad64c46eaa0cabe10` (5b7906f) | protocol ported onto v2 core with all §3.7 fixes; client-sequence, access-control and If-header tests (worker: 221 tests green) | litmus run (`basic copymove props locks http`), final review/report |
| Files API | `worktree-agent-a18ffe24ec8f19d17` (fe347d7) | files/upload/archive (streaming ZIP64 writer, form POST)/trash services + routes + tests; shared docs | full `scripts/api-e2e.sh` run and per-domain tally, report |
| Sites | `worktree-agent-ab077d2596c12b846` (f1ae559) | backend complete: contract, unified publish pipeline, Luma page renderers, PBKDF2 passwords (legacy SHA-256 accepted), hosting, `/api/sites` (worker: 133 tests green) | frontend: `/sites` page, zip deploy, `openPublishDialog` for all 8 kinds, file action, screenshots |
| Sharing | `worktree-agent-a2ce65455d847b757` (34cb685 WIP) | backend complete: shares + Luma landing, collect + page, image host (`serveImageHost`) with tests | frontend: `/shares`, `openShareDialog`, `/requests` + `openCollectDialog`, `/images`, `openPasteDialog`, `/trash`, file actions, screenshots |
| Media | `worktree-agent-a9a234923153610d3` (1444965 WIP) | thumbs v2 + photos endpoints; layout/EXIF utilities; thumbnail pipeline (worker), `FileThumbnail`, justified `PhotoGrid` | lightbox (`MediaHost`/`openPreview`, all file types incl. text editing), `/photos` timeline, file actions, screenshots |
| File browser | `worktree-agent-af58482e1f32d4a98` (b7ecb73 WIP) | models, stores, operations, clipboard; dialogs, inspector, actions, quick access; toolbar view modes in progress | finish toolbar/views (grid/list/photos), selection + marquee, 2-D keyboard, DnD (internal move + OS drop), search UI, `/recent`, screenshots |
| Transfers | `worktree-agent-afc0626c10e5233a6` (bb81f20 WIP) | framework-free engine with tests (scheduling, multipart resume, retries, controls, conflicts); UI in progress | finish indicator/panel, conflict prompt, `downloadFile`/`downloadArchive`, file action, screenshots |
| Settings & access | `worktree-agent-ac2ae71c8e6258527` (9981a88 WIP) | backend: passkeys, `/api/setup` health check, session IPs; settings sections in progress (was on WebDAV) | finish sections (features, access tokens/devices, WebDAV guides, sessions, passkeys, integrations, storage/about), `/setup`, `/playground`, passkey login, screenshots |

WIP commits are marked `wip(<slice>): paused mid-slice (unfinished, may not typecheck)`.

### Slice scope (condensed briefs)

Common rules for every slice: work only in the slice's files; use `worker/core` and existing
services instead of copying helpers; legacy wire contracts and zero migration are hard constraints
(`scripts/api-e2e.sh` must keep passing — never edit it); UI uses `src/components/ui` (base-luma),
tokens only, all strings through i18n (zh + en), Luma rules in architecture §4.7; type-check with
`npx tsc -p tsconfig.{worker,app}.json --noEmit` (not `-b` inside worktrees), test with
`npx vitest run --project {worker,web} <paths>`; commit early and often; do not edit `docs/*.md`
(report doc changes instead).

- **WebDAV** — owns `worker/webdav/**`. Port `legacy/functions/webdav/**` onto core Storage/auth;
  PUT and `?uploads` through `services/uploads`; DELETE through `services/trash`; token scope
  `webdav` with readOnly/root; keep every compatibility detail and implement every fix in §3.7.
- **Files API** — owns `worker/routes/{files,uploads,archive,trash}.ts`, `worker/services/{files,archive,trash}/**`,
  `shared/api/{files,uploads,trash}.ts`. Download (Range), mkdir, rename/move trees, copy, delete
  (+`soft=1`), search, backup, counts, upload (all legacy modes + `X-File-Mtime`), archive (GET/POST/form,
  ZIP64 streaming), trash list/restore/delete + retention cron.
- **Media** — owns `worker/routes/{thumbs,photos}.ts`, `worker/services/{thumbs,photos}/**`,
  `shared/api/{thumbs,photos}.ts`, `src/features/media/**` and the `/photos` page. v2 thumbnails
  generated client-side (Web Worker, WebP grid 480 / view 1920, EXIF via exifr, HEIC via heic-to,
  video posters), `handleUploadedFile` from local files, justified virtualised `PhotoGrid`,
  immersive lightbox (shared-element open, pinch/swipe/zoom, filmstrip, EXIF panel, video/audio/PDF/
  text-edit with If-Match, Markdown), `/photos` timeline.
- **File browser** — owns `src/features/files/**`, `src/features/search/**`, `/recent`. Selection
  (click/modifier/range/marquee), 2-D keyboard, context menus + toolbar + selection bar from the
  registry, dialogs (new folder/text file, rename, move/copy with lazy folder tree, delete with undo),
  inspector, internal DnD + OS drop (folder traversal → `enqueueUpload`) + paste upload, grid/list/
  photos views, folder counts, breadcrumbs with sibling dropdowns, search provider + results page.
- **Transfers** — owns `src/features/transfers/**`. Lanes (6 requests / ~128 MB in flight; downloads 2),
  single vs multipart (`WEB_MULTIPART_THRESHOLD`, 3 parts per file), XHR progress throttled to 4–10 Hz,
  pause/resume/cancel, retries with backoff + Retry-After, resume via uploadId/parts, conflict prompt
  (replace/keep both/skip, apply to all), `media.handleUploadedFile` after success, native
  `downloadFile` and form-POST `downloadArchive`, indicator + panel (popover / drawer), aria-live.
- **Sharing** — owns `worker/routes/{shares,collect,images}.ts`, `worker/services/{shares,collect,images}/**`,
  share/collect pages, `shared/api/{shares,collect,images}.ts`, `src/features/{shares,requests,images,paste,trash}/**`.
- **Sites** — owns `worker/routes/sites.ts` (incl. SITES_HOST/custom-domain handlers),
  `worker/services/sites/**`, `worker/pages/sites/**`, `shared/api/sites.ts`, `src/features/sites/**`.
  Exposes service functions for MCP (publish/list/configure/delete).
- **Settings & access** — owns `worker/routes/{passkeys,setup}.ts`, `worker/services/{passkeys,setup}/**`,
  `shared/api/{passkeys,setup}.ts`, `src/features/{settings,setup,auth,playground}/**`.

## How to resume

1. Read this file and `docs/architecture.md`. `git log --oneline refactor/v2 -5`; check each worktree
   with `git -C .claude/worktrees/<agent> log --oneline f3586e4..HEAD`.
2. Finish the slices. Same Claude session: resume each agent with SendMessage to its agent id (the
   suffix of the worktree name, e.g. `ad64c46eaa0cabe10`). New session: spawn one agent per unfinished
   slice, told to work inside its existing worktree (`.claude/worktrees/agent-…`, symlinked
   `node_modules`, copied `.dev.vars`) from the branch HEAD, with the slice scope above.
   **Run at most 3–4 agents at once** — eight in parallel exhausted the 5-hour usage limit.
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

## Environment notes

- Local Node 26.12.1; the v2 test stack runs without extra flags.
- `npx playwright` Chromium is installed in the user cache; `scripts/screenshots.ts` drives visual checks.
- Docker image `davflare-litmus:1` is built locally (litmus 0.13).
- Local R2 state lives in `.wrangler/state` (per worktree); delete it to reset.

## Suggested skills

`frontend-design`, `emil-design-eng`, `apple-design` (UI slices and polish); `improve-animations`
(motion pass); `code-review` and `post-change-reuse-review` (before merging slices); `tdd`
(MCP slice); `diagnosing-bugs` (integration failures).
