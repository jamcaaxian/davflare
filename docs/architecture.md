# Davflare v2 — Architecture

Davflare is a personal cloud drive on Cloudflare: an R2 bucket served by one Worker that is at once
a web app (React SPA), a WebDAV server, an Open API, an MCP server, a share/collect landing host and
a static-site + image host. This document is the contract every contributor (human or agent) builds
against. When the code and this document disagree, fix one of them in the same change.

## 0. Ground rules

1. **Zero migration.** An existing bucket and existing env vars (`WEBDAV_USERNAME`, `WEBDAV_PASSWORD`,
   `WEBDAV_PUBLIC_READ`, `TRASH_RETENTION_DAYS`, `SITES_HOST`, binding `BUCKET`) must work on the
   first deploy. Never move/rename existing keys or change stored JSON in a backward-incompatible way.
   New JSON fields are optional; new key prefixes are fine (see §3.5).
2. **Every upstream feature stays**, and every public wire contract stays: Open API paths, params,
   status codes and JSON shapes (`docs/API.md`), WebDAV behaviour, MCP tool names/arguments,
   `/share/{token}`, `/collect/{token}`, `SITES_HOST/{slug}/…`, `SITES_HOST/i/{id}`, custom site
   domains. Out-of-repo clients depend on them: `cli/`, `extension/`, `picgo-plugin-davflare/`,
   `action.yml`, `agents/examples/`. `scripts/api-e2e.sh` is the executable contract and must pass.
   Additive changes (new optional fields, new endpoints, more permissive limits) are allowed.
3. **Metadata lives in R2.** No D1/KV/Durable Objects.
4. **Runtime:** Workers + Static Assets on the paid plan: 30 s CPU per request by default, 10,000
   subrequests per invocation, 128 MB memory per isolate, 6 simultaneous outbound connections,
   request bodies ≤ 100 MB (zone plan). Cron Triggers and the Rate Limiting binding are available.
5. **UI:** React 19, Tailwind CSS v4, shadcn/ui style `base-luma` on Base UI primitives. No MUI.
6. **One of each:** one storage layer, one auth layer, one error format, one path-normalisation rule,
   one multipart implementation, typed contracts in `shared/`. No copy-pasted helpers.

The previous implementation lives in `legacy/` (read-only reference; deleted when the port is done).
`legacy/functions/**` is the old backend, `legacy/src/**` the old UI and its tests.

## 1. Repository layout

```
worker/                 Cloudflare Worker (Hono)
  index.ts              entry: host dispatch + fetch/scheduled handlers
  app.ts                Hono app: middleware chain + route mounting
  env.ts                Env bindings type
  core/                 cross-cutting infrastructure (no business rules)
  core/auth/            principals, sessions, tokens, guards, CSRF
  services/<domain>/    business logic, shared by routes, WebDAV and MCP
  routes/<domain>.ts    HTTP adapters (parse → service → legacy-compatible response)
  webdav/               WebDAV protocol
  mcp/                  MCP JSON-RPC server; tools call services directly
  pages/                server-rendered HTML (share landing, collect page, site generators)
  scheduled.ts          cron maintenance
  test/                 test helpers (fixtures, auth helpers)
shared/                 isomorphic code used by worker AND web (no DOM, no Workers APIs)
  api/<domain>.ts       request/response DTOs — the API contract
  paths.ts constants.ts …
src/                    React SPA
  main.tsx  app/        bootstrap, providers, router, shell
  components/ui/        shadcn base-luma components (CLI-managed; edit sparingly)
  components/           app-level shared components
  features/<feature>/   feature modules (pages, components, hooks, stores)
  lib/                  api client, i18n, formatting, utilities
  hooks/                shared hooks
public/                 static files copied to the asset root (_headers, manifest, icons)
legacy/                 old implementation, reference only
cli/ extension/ picgo-plugin-davflare/ agents/ skills/ action.yml   unchanged clients
```

Path aliases: `@/…` → `src/…` (web only), `@shared/…` → `shared/…` (both). Worker code imports
worker modules relatively.

## 2. Request flow

```
request ─► worker/index.ts (assets.run_worker_first = true, so the Worker sees everything)
  ├─ Host == SITES_HOST ─────────► sites host: GET/HEAD only; /i/{id} image host, /{slug}/… sites
  ├─ path ∈ /api/* /webdav[/*] /mcp[/*] /share/* /collect/* ─► Hono app (worker/app.ts)
  ├─ Host has a custom-site mapping (isolate-cached, negative-cached) ─► that site at "/"
  └─ otherwise ──────────────────► env.ASSETS.fetch(request)  (SPA; not_found → index.html)
```

The Hono app's middleware chain: request id + timing → error boundary → principal resolution →
feature-flag gates → CSRF (cookie principals, unsafe methods) → route.

## 3. Backend

### 3.1 Conventions

- Hono generics: `type AppEnv = { Bindings: Env; Variables: { principal: Principal; requestId: string } }`.
- **Errors:** throw `new HttpError(status, code, message?)` from anywhere. `/api/*` renders
  `{"error":{"code":"…","message":"…"}}`; WebDAV renders plain text (or a DAV error XML where the
  RFC says so); pages render HTML. Exception: endpoints whose documented legacy body differs keep it
  (e.g. collect uses `{"error":"<code>"}`; WebDAV status codes are part of the contract).
- **Validation:** small typed helpers in `core/validate.ts`; never trust `as`.
- **Bulk R2 work** goes through `mapLimit(items, limit, fn)` (default 6). Never unbounded
  `Promise.all` over user-controlled lists. Recursive operations are capped by
  `MAX_TREE_OBJECTS` (3000) per request and fail with 400 `too_many_objects` *before* mutating.
- **Bodies are streamed.** Do not `arrayBuffer()`/`text()` an upload or an object unless it is
  bounded and small (≤ 2 MB). Uploads stream into `R2Bucket.put`.
- **No hidden global state** except explicit isolate caches in `core/cache.ts` (TTL + invalidate).
- Structured logs only for errors and slow operations: `console.log(JSON.stringify({…}))`.

### 3.2 Core modules (`worker/core/`)

| Module | Responsibility |
| --- | --- |
| `http.ts` | `HttpError`, `jsonError`, response helpers, `onError`, request id |
| `paths.ts` | re-exports `shared/paths.ts` + URL ↔ key helpers for WebDAV/API |
| `storage.ts` | the R2 drive layer (below) |
| `concurrency.ts` | `mapLimit`, `batches` |
| `security.ts` | `sha256Hex`, `timingSafeEqual` (constant-time, no length leak), `randomToken`, `escapeHtml`, `safeJsonForScript`, base64url |
| `cache.ts` | `TtlCache<K,V>` for isolate-local caching with explicit invalidation |
| `flags.ts` | feature flags `_$flaredrive$/config.json` (cached 5 s, invalidated on write) |
| `ratelimit.ts` | wraps `AUTH_LIMITER` / `PUBLIC_LIMITER`; no-op when the binding is absent |
| `contentType.ts`, `disposition.ts` | ported from legacy: safe inline types, RFC 5987 filenames |
| `validate.ts` | input parsing helpers |

**Storage layer (`core/storage.ts`)** — the only module that talks to `env.BUCKET` for user data.
It owns the on-bucket conventions:

- directory marker = zero-byte object at the key **without** trailing slash,
  `httpMetadata.contentType = "application/x-directory"`, `customMetadata.resourcetype = "<collection />"`;
  prefix-only "virtual" directories (children but no marker) are valid directories too;
- `customMetadata.thumbnail` = v1 thumbnail digest; `lock_records`, legacy lock fields and
  `dead_property:{ns}:{name}` belong to WebDAV; `davflareGenerated: "1"` marks generated site pages;
- `customMetadata.mtime` (new, optional, ms epoch) = logical modification time. When present it wins
  over `uploaded`. Metadata-only rewrites (LOCK, PROPPATCH) must preserve it so `getlastmodified`
  and sync clients do not see a phantom change.

API sketch (final signatures are in the code):

```ts
stat(key): Promise<{ kind: "file"; object: R2Object } | { kind: "dir"; marker?: R2Object } | null>
listChildren(dir, { cursor?, limit?, include? }): Promise<{ items: Entry[]; cursor?: string }>
walk(prefix, { limit }): AsyncIterable<R2Object>        // recursive, enforces MAX_TREE_OBJECTS
ensureDirectory(key) / ensureParents(key)               // marker objects for missing ancestors
copyObject(from, to, { customMetadata? })               // streaming get → put
moveTree(from, to, { overwrite }) / copyTree(…)         // copy first, then delete; never delete target first
deleteKeys(keys)                                        // batched delete(keys[≤1000])
putFile(key, body, { contentType, customMetadata, onlyIf? })
```

### 3.3 Authentication and authorisation

**Principals** (`core/auth/principal.ts`):

```ts
type Principal =
  | { kind: "owner"; via: "session"; sessionId: string }
  | { kind: "owner"; via: "basic" }                        // WEBDAV_USERNAME/PASSWORD
  | { kind: "token"; tokenId: string; scopes: TokenScope[]; readOnly: boolean; root?: string }
  | { kind: "public" }
type TokenScope = "api" | "mcp" | "webdav"
```

Resolution order: session cookie → `Authorization: Basic` (owner credentials, else a token used as
the password) → `Authorization: Bearer` / `X-Api-Key` → public. Owner credentials come only from
env; empty credentials fail closed.

- **Web sessions** replace "password in localStorage". `POST /api/auth/login` checks the owner
  credentials (constant time, `AUTH_LIMITER` per IP) and creates `_$flaredrive$/sessions/{sid}.json`
  `{ id, secretHash, createdAt, lastSeenAt, expiresAt, userAgent, ip? }`. Cookie
  `__Host-df_session` (HTTPS) / `df_session` (plain HTTP dev) = `{sid}.{secret}`, `HttpOnly`,
  `Secure` on HTTPS, `SameSite=Lax`, `Path=/`, 30-day sliding expiry (refresh at most daily).
  Validation is isolate-cached for 60 s. Logout deletes the record. Because the cookie travels with
  same-origin requests, media loads natively (`<img src="/webdav/…">`, `<video>` with Range) — no
  blob URLs.
- **CSRF:** for session principals, unsafe methods (`POST PUT PATCH DELETE MKCOL COPY MOVE PROPPATCH
  LOCK UNLOCK`) require `Origin` (or `Referer`) to match the request origin, else 403.
- **Access tokens** = the existing API keys at `_$flaredrive$/apikeys/{id}.json` (format unchanged:
  `fd_…`, SHA-256 `keyHash`). New optional fields: `scopes` (absent ⇒ legacy `["api","mcp"]`),
  `readOnly`, `root` (path prefix the token is confined to), `kind: "api" | "device"` (UI grouping).
  A token with scope `webdav` can be used as the WebDAV password (any username) — that is how
  per-device, revocable, optionally read-only WebDAV credentials work. Lookup is O(1) through
  `_$flaredrive$/apikey-index/{keyHash}` → `{ id }`, back-filled lazily for legacy keys (fallback
  scan once, then index). `lastUsedAt` is written at most hourly with an ETag condition so a
  revoked key is never resurrected.
- **Passkeys (WebAuthn)** are an optional second login method for the owner:
  `_$flaredrive$/passkeys/{credentialId}.json`; `@simplewebauthn/server`.
- **Guards** (`core/auth/guards.ts`): `requireOwner()`, `requireScope("api" | "mcp" | "webdav")`
  (owner always passes), `requireWritable()` (rejects read-only tokens), `assertWithinRoot(key)`.
- **Feature flags** keep their semantics: `apiKey` off ⇒ token principals are rejected (401);
  `mcp` off (or `apiKey` off) ⇒ `/mcp` 404; `webdav` off ⇒ `/webdav` 404 **for non-session
  principals** (the web UI keeps working because it authenticates with a session, not a forgeable
  header); `sites` / `imageHost` off ⇒ those hosts 404. `X-Davflare-UI` is no longer a trust signal.
- `WEBDAV_PUBLIC_READ=1` still allows anonymous `GET HEAD PROPFIND OPTIONS` on `/webdav`.

### 3.4 Services

| Service | Owns |
| --- | --- |
| `services/files` | list, stat, mkdir, rename/move, copy, delete (hard), search, backup, counts, usage |
| `services/uploads` | single PUT and multipart create/part/complete/abort (used by `/api/upload`, WebDAV `?uploads`, MCP) |
| `services/trash` | soft delete, restore, empty, retention purge (lazy + cron) |
| `services/archive` | zip streaming (ZIP64 when needed) |
| `services/shares` | share records, extract-code gate, landing data |
| `services/collect` | file-request links (anonymous write-only uploads) |
| `services/images` | image host |
| `services/sites` | site config, serving, publishing pipelines, custom hostnames |
| `services/thumbs` | v1 thumbnails (+ref counts), v2 thumbnails, photo metadata index |
| `services/tokens`, `services/sessions`, `services/passkeys` | credentials |
| `services/agents` | `agents/` tree pull/push |
| `services/setup` | post-deploy health check |

Soft delete (trash) writes the trash record **first** (`state: "moving"`), then copies, then deletes
sources, then marks the record complete — a crash never loses data and leaves a visible, restorable
record. Existing records without `state` are complete.

### 3.5 R2 key layout

Existing — must stay readable and writable in the same format:

| Key | Contents |
| --- | --- |
| user keys (anything else) | files; directory markers per §3.2 |
| `_$flaredrive$/config.json` | `{ webdav, mcp, apiKey, sites, imageHost }` booleans |
| `_$flaredrive$/apikeys/{id}.json` | token record (`keyHash`, `prefix`, `name`, `createdAt`, `expiresAt`, `lastUsedAt`, `createdBy`, …) |
| `_$flaredrive$/thumbnails/{sha1}.png`, `…/thumbnails/refs/{digest}/{path}` | v1 thumbnails (144 px) + ref markers; public GET via `/webdav/_$flaredrive$/thumbnails/…` |
| `_$flaredrive$/trash/{id}.json`, `…/trash/{id}/…` | trash records `{ originalKey, name, deletedAt, size, virtualDir, items:[{source,target}] }` + copies; id `${Date.now()}-${uuid}` |
| `_$flaredrive$/shares/{token}.json` | `{ key, name, isDir, expiresAt, createdAt, extractCode }` |
| `_$flaredrive$/img/{32hex}` | image host objects, `customMetadata { name, contentType }` |
| `_$flaredrive$/collects/{token}.json`, `…/collect-staging/{token}/{uuid}` | file-request links + staged parts |
| `_$flaredrive$/sites/{slug}.json`, `…/site-hostnames/{host}`, `…/site-publish/{slug}.json` | site config, custom domain index, publish plans |
| `_$flaredrive$/setup-probe/{id}` | health-check probes |
| `sites/{slug}/…` (+ `.davflare-manifest.json`, `.davflare-album.json`) | published sites |
| `agents/{global\|agent\|agent/project}/{skills\|rules\|mcp}/…` | agent tree |
| `{name}.conflict-<UTC>{ext}` | `/api/backup` results |

New (additive):

| Key | Contents |
| --- | --- |
| `_$flaredrive$/sessions/{sid}.json` | web sessions |
| `_$flaredrive$/passkeys/{credentialId}.json` | WebAuthn credentials |
| `_$flaredrive$/apikey-index/{keyHash}` | token lookup index |
| `_$flaredrive$/thumbs/v2/{etag}/{size}.webp` | v2 thumbnails (`size` ∈ `grid` ≈480 px long edge, `view` ≈1920 px), `customMetadata { w, h }` |
| `_$flaredrive$/photo-index/{sha256(dir)}.json` | per-folder media metadata `{ dir, entries: { [name]: { etag, w, h, taken?, … } } }` |
| `_$flaredrive$/stats/usage.json` | cached storage usage |

Cookies that must keep working: `fd_share_code` (Path `/share/{token}`).

### 3.6 HTTP surface

All legacy endpoints keep their contract (`docs/API.md`, `legacy/functions/**`). Changes are additive:
every endpoint that accepted the owner's Basic credentials or an API key also accepts the owner's
session; "API-key only" endpoints (`/api/list`, `/api/download`, `/api/mkdir`, `/api/rename`,
`/api/copy`, `/api/delete`, `/api/stat`, `/api/backup`, `/api/upload`) now accept owner principals too.

New endpoints (DTOs in `shared/api/*`):

| Method & path | Purpose |
| --- | --- |
| `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | sessions |
| `GET /api/auth/sessions`, `DELETE /api/auth/sessions/:id`, `DELETE /api/auth/sessions` | list/revoke sessions (all but current) |
| `POST /api/auth/passkeys/{register,login}/{options,verify}`, `GET/DELETE /api/auth/passkeys[/:id]` | passkeys |
| `GET/PUT /api/thumbs/:etag/:size` | v2 thumbnails (owner/token read; owner write) |
| `GET /api/photos?prefix=&cursor=&limit=` | media across the drive (or a subtree) merged with the photo index |
| `POST /api/photos/meta` | merge `{ dir, entries }` into the photo index |
| `GET /api/usage` | `{ objects, bytes, updatedAt }` |
| `GET /api/list?…&media=1` | legacy list plus optional `media: { w, h, taken? }` per item |

### 3.7 WebDAV

Port `legacy/functions/webdav/**` behaviour exactly, including the hard-won compatibility details:
`d:`-prefixed XML (Legado), CORS allowing `cache-control`/`pragma` (Remotely Save), `/webdav` → 307
`/webdav/`, directory URL without slash → 301, HTML listing for directory GETs, ETag on PUT, 304 on
If-None-Match, invalid Range → 200, safe Content-Type + `CSP: sandbox` + `nosniff` for active types,
RFC 5987 Content-Disposition, dead-property round-trips, lock model incl. legacy lock fields, virtual
directories, v1 thumbnail refs (leak rather than delete). Fixes on top:

- `DELETE /webdav/` (root) → 403; deletes of trees larger than `MAX_TREE_OBJECTS` → 507 before mutating.
- WebDAV `DELETE` moves into the trash (same records as the web UI) so a mis-configured sync client
  is recoverable.
- COPY/MOVE with `Overwrite: T` copy first, then remove stale target entries, then (MOVE) delete the
  source — never delete the target first. Bounded concurrency.
- LOCK/UNLOCK/PROPPATCH rewrites use `onlyIf: { etagMatches }` and preserve `customMetadata.mtime`;
  `X-OC-Mtime` on PUT sets `mtime` (Nextcloud-style clients).
- PUT streams into R2 when `Content-Length` or `X-Expected-Entity-Length` (Finder) is known.
- PROPFIND responses are streamed; `Depth: infinity` keeps RFC behaviour but is bounded.
- Token principals honour `readOnly` and `root`.

Regression nets: ported protocol tests + `scripts/run-litmus.sh` (Docker) + `scripts/api-e2e.sh`.

### 3.8 Caching

Isolate caches (TTL): flags 5 s, session validation 60 s, token lookups 60 s, site-hostname lookups
60 s (including negative results). v2 thumbnails: `Cache-Control: private, max-age=31536000, immutable`
(ETag-addressed). Hashed SPA assets are immutable (asset `_headers`).

## 4. Frontend

### 4.1 Stack

React 19 · Vite 8 · Tailwind v4 · shadcn/ui `base-luma` (Base UI) · lucide-react · TanStack Router
(code-based routes) · TanStack Query · TanStack Virtual · zustand · motion · sonner · cmdk · exifr ·
heic-to (lazy).

### 4.2 Structure

```
src/app/            providers.tsx router.tsx shell/ (sidebar, topbar, mobile tab bar, command palette host)
src/features/
  auth/             login page, passkeys, session bootstrap, legacy-credential upgrade
  files/            browser (grid/list/photos layouts), selection, context menus, dnd, keyboard, inspector, dialogs
  media/            thumbnail pipeline (web worker), lightbox/preview, photos timeline
  transfers/        upload/download engine (framework-free store) + UI
  shares/ requests/ images/ paste/ trash/    sharing & inbox features
  sites/            sites page + publish dialogs
  settings/         appearance, features, access tokens/devices, sessions, passkeys, integrations, setup
  playground/       MCP playground
  search/           command palette + global search
src/lib/            api/ (client + endpoint modules), i18n/, format.ts, paths.ts, utils.ts
```

Features may import from `@/lib`, `@/components`, `@/hooks` and their own folder. Cross-feature
imports go through a feature's `index.ts` public surface.

### 4.3 Routes

| Path | Page |
| --- | --- |
| `/` | redirect → `/files` |
| `/files/$` | file browser at a folder (`/files/Photos/2024/`) |
| `/photos` | timeline of all photos/videos |
| `/recent` | recently opened |
| `/shares` · `/requests` · `/images` · `/sites` · `/trash` | features |
| `/settings/$section?` | settings (appearance, features, access, sessions, integrations…) |
| `/setup` | post-deploy checklist |
| `/playground` | MCP playground |
| `/login` | sign in |

Search params (typed): `view`, `sort`, `order`, `q`, `preview` (open file). Legacy URLs are
redirected on boot: `#/a/b/` → `/files/a/b/`, `#/trash|shares|sites|images|settings|setup` →
same path, `#/mcp` → `/playground`, `?p=folder` → `/files/folder/`.

### 4.4 Data

TanStack Query owns server state. Query keys: `["folder", path]` (infinite, `/api/list` pages of
500), `["stat", path]`, `["search", q]`, `["photos", prefix]`, `["trash"]`, `["shares"]`,
`["requests"]`, `["images"]`, `["sites"]`, `["tokens"]`, `["sessions"]`, `["config"]`, `["me"]`.
Mutations update caches optimistically and invalidate affected folders. Local UI state lives in
small zustand stores (prefs persisted to `localStorage` under `davflare.*`; selection; transfers).

### 4.5 API client

`src/lib/api/client.ts`: `fetch` wrapper with `credentials: "same-origin"`, JSON helpers, typed
`ApiError { status, code, message }`, 401 → session expired event → login route. Endpoint modules
per domain return types from `shared/api/*`. Media URLs come from `fileUrl(key)` (`/webdav/` +
encoded segments). **Extension embed mode** (`src/embed/extension.tsx`): API base URL and an
`Authorization` header come from `chrome.storage`; media then loads via authenticated fetch → blob
(only in that mode); router uses hash history.

### 4.6 Media pipeline

- Grid thumbnails: `/api/thumbs/{etag}/grid`; on 404 the client generates it in a Web Worker
  (`createImageBitmap` + `OffscreenCanvas` → WebP, aspect preserved; HEIC via lazy `heic-to`; video
  poster via `<video>` frame) and `PUT`s it back so every device benefits. v1 144 px thumbnails act
  as blurred placeholders while the v2 thumbnail loads. EXIF (`exifr`, header bytes via Range)
  feeds `/api/photos/meta` (date taken, dimensions, camera).
- Photos layout: justified rows from known aspect ratios, virtualised with TanStack Virtual.
- Lightbox: full-bleed dark viewer, shared-element open/close (motion `layoutId`), swipe/pinch/
  double-tap zoom, keyboard, filmstrip, info panel (EXIF), prefetch neighbours, `view` size first
  then original on zoom, video/audio native players with Range, PDF, text/code with editing
  (`PUT /webdav/…` + `If-Match`).

### 4.7 Design language — Luma

Luma is shadcn's macOS-Tahoe-inspired style without glass: rounded geometry, soft elevation,
generous spacing. Rules:

- Use the shadcn components in `src/components/ui`; compose, don't fork. Variants via `cva`.
- Colours only through tokens (`bg-background`, `text-muted-foreground`, `bg-card`, `border`…);
  the brand accent `--brand` (Davflare orange) is for the logo, active navigation, selection and
  progress — primary actions stay neutral (Luma default). Never hard-code hex/rgb in components.
- Radius scale from `--radius`; pills (`rounded-4xl`) for buttons/chips per Luma; cards
  `rounded-2xl`–`rounded-3xl`; soft shadows (`shadow-xs`…`shadow-lg`) instead of heavy borders.
- Typography: Inter Variable + CJK fallback (`PingFang SC`, `Hiragino Sans GB`, `Microsoft YaHei`,
  `Noto Sans SC`); `tabular-nums` for sizes/dates/counters; restrained weights (400/500/600).
- Content first: thumbnails fill their cells, chrome recedes; progressive disclosure (hover/focus
  actions, overflow menus grouped with separators, destructive items in `variant="destructive"`).
- Motion: 150–250 ms, ease-out or spring; functional transitions only (enter/exit, shared element,
  layout); honour `prefers-reduced-motion`.
- Responsive: sidebar ≥ md; mobile gets a bottom tab bar, drawers for menus, full-screen lightbox.
- Accessibility: WCAG AA contrast, visible `focus-visible` rings, real `button`/`a` elements,
  roving focus in grids, labelled icon buttons, `aria-live` for transfer status.
- Light and dark are both first-class; check every screen in both.

### 4.8 i18n

Typed dictionaries per feature (`src/features/<f>/i18n.ts`, `{ key: { zh, en } }`) registered in
`src/lib/i18n`. `useT()` returns `t(key, vars?)` with compile-time key checking. Default language
from the browser (`zh*` → Chinese), user override persisted. Dates/numbers via `Intl` with the
active locale. No user-visible string literals in components.

## 5. Testing

- `vitest.config.ts` has two projects: **worker** (runs inside workerd via `@cloudflare/vitest-plugin`,
  real R2 simulation, `SELF.fetch` integration tests, per-test isolated storage) and **web** (jsdom +
  Testing Library). Test behaviour, not implementation; no coverage-chasing tests.
- Port the valuable legacy backend tests (WebDAV protocol, uploads, thumbnails GC, shares, trash,
  collect, sites, MCP) into `worker/**/*.test.ts` against the new modules.
- `scripts/run-e2e.sh`: build, boot the Worker locally, run `scripts/api-e2e.sh`. `scripts/run-litmus.sh`
  runs litmus in Docker.
- UI smoke + screenshots with Playwright (`scripts/screenshots.ts`).

## 6. Commands

```
npm run dev          vite dev (SPA + Worker in workerd, local R2 under .wrangler/)
npm run build        tsc -b && vite build  → dist/client (assets) + dist/worker (bundle + wrangler.json)
npm run preview      build + run the production bundle locally
npm run deploy       build + wrangler deploy
npm test             vitest (worker + web)
npm run test:e2e     API contract suite against a local Worker
npm run typecheck    tsc -b
```
