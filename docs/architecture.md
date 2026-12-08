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

The previous implementation (Cloudflare Pages Functions + the old UI) was kept in `legacy/` during
the port and removed once v2 shipped. Comments that cite `legacy/functions/…` or `legacy/src/…` refer
to that code as of upstream commit `79d16fd` (in this repository's history): drop the `legacy/`
prefix and read it with `git show 79d16fd:functions/api/shares.ts`, or on
[fanchenggang/Davflare@79d16fd](https://github.com/fanchenggang/Davflare/tree/79d16fd).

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
- **Errors:** throw `new HttpError(status, code, message?)` from anywhere (helpers in
  `core/http.ts`: `badRequest`, `unauthorized`, `forbidden`, `notFound`, `conflict`, `pathError`,
  `expectKey`, `tooManyObjects`, `notImplemented`). `/api/*` and `/mcp` negotiate the body: a request
  whose `Accept` includes `application/json` (the web app) gets `{"error":{"code","message"}}`;
  anything else (curl, davflare-cli, scripts) gets the message as `text/plain` — the legacy bodies,
  including the legacy Chinese messages, which are kept verbatim. WebDAV renders plain text (or DAV
  error XML where the RFC says so); pages render HTML. Collect keeps its documented
  `{"error":"<code>"}`. `/api` errors never send `WWW-Authenticate` (no browser login popups).
- **Validation:** small typed helpers in `core/validate.ts`; never trust `as`.
- **Bulk R2 work** goes through `mapLimit(items, limit, fn)` (default 6). Never unbounded
  `Promise.all` over user-controlled lists. Recursive operations are capped by
  `MAX_TREE_OBJECTS` (3000) per request and fail with 400 `too_many_objects` *before* mutating.
- **Bodies are streamed.** Do not `arrayBuffer()`/`text()` an upload or an object unless it is
  bounded and small (≤ 2 MB). Uploads stream into `R2Bucket.put`.
- **No hidden global state** except explicit isolate caches in `core/cache.ts` (TTL + invalidate).
- **Never share a pending promise between requests.** Module-level caches store resolved values
  only. A promise created by one request cannot settle in another and is dropped when its request
  ends (`handle_cross_request_promise_resolution`); sharing the in-flight session read turned one
  cancelled page load into 500s for concurrent requests (2026-11-24).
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

API (`new Storage(env.BUCKET)`; see the file for details):

```ts
stat(key)                     → { kind: "file", key, object } | { kind: "dir", key, marker: R2Object | null } | null
listChildren(prefix, { cursor?, limit? }) → { entries: Entry[], cursor? }   // one R2 page, "" or "a/b/"
listAllChildren(prefix)       → Entry[]                                     // merged across pages
walk(prefix, { limit? })      → AsyncGenerator<R2Object>   // recursive; throws too_many_objects past limit
collectTree(dirKey, limit?)   → R2Object[]                 // descendants (no marker), before mutating
ensureParents(key) / ensureDirectory(key) → "created" | "directory" | "prefix" | "file"
putFile(key, body, { contentType?, customMetadata?, mtime?, onlyIf?, ensureParents? }) → R2Object | null
rewriteMetadata(key, update, { expected? }) → R2Object | null   // etagMatches + uploadedBefore guard
copyObject(from, to) / copyFile(from, to, { overwrite? }) / moveFile(…)
copyTree(from, to, { overwrite?, limit?, move? }) / moveTree(…) → { copied, deleted }
deleteTree(dirKey) / deleteObjects(objects) / deleteKeys(keys)  // ≤1000 per batch; deleteObjects releases v1 thumbnail refs
```

Helpers: `isDirectoryMarker`, `directoryMarkerOptions`, `logicalMtime`, `parseMtime`,
`isValidThumbnailDigest`, `thumbnailObjectKey`, `thumbnailRefKey`. Copies drop WebDAV lock
metadata and pin `mtime`; `copyObject`/`putFile` add v1 thumbnail refs, deletes release them.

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
  `_$flaredrive$/apikey-index/{keyHash}` → `{ id }`. Legacy keys have no index entry: the first
  miss scans all records once, indexes every one and writes `apikey-index/.complete`; from then on a
  miss means "invalid key" without scanning (new tokens are indexed on creation). Lookups are
  isolate-cached for 60 s. `lastUsedAt` is written at most hourly with an ETag condition so a
  revoked key is never resurrected.
- An invalid presented credential resolves to `{ kind: "public", failure }` (`bad_credentials`,
  `session_invalid`, `token_invalid`, `token_expired`, `token_disabled`) so routes answer 401 with
  the legacy message (`缺少 API 密钥`, `无效的 API 密钥`, `API 密钥已过期`, `API 密钥已关闭`).
- **Signed file links** (`core/auth/fileLinks.ts`, v2.1): `GET /api/file-link?path=` (owner)
  returns `/webdav/{key}?exp=…&sig=…`, an HMAC over (key, exp) with a key derived from the owner
  credentials (`core/auth/ownerKey.ts`, the same derivation as the share extract-code cookie). The
  WebDAV handler accepts it for `GET`/`HEAD` of that one key until `exp` (one to two hours, rounded
  to the hour so a file keeps one URL), whoever sends it; a bad or expired link is 403 even for the
  owner, changing the password revokes every link, and link responses carry
  `Referrer-Policy: no-referrer`. The extension's drive view uses them for
  `<video>`, `<audio>`, the PDF frame and video thumbnails, which cannot send its Basic credentials;
  without them those were downloaded whole as blobs.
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

All legacy endpoints keep their contract (`docs/API.md`; the original code at `79d16fd:functions/**`). Changes are additive:
every endpoint that accepted the owner's Basic credentials or an API key also accepts the owner's
session; "API-key only" endpoints (`/api/list`, `/api/download`, `/api/mkdir`, `/api/rename`,
`/api/copy`, `/api/delete`, `/api/stat`, `/api/backup`, `/api/upload`) now accept owner principals too.

New endpoints (DTOs in `shared/api/*`):

| Method & path | Purpose |
| --- | --- |
| `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | sessions |
| `GET /api/auth/sessions`, `DELETE /api/auth/sessions/:id`, `DELETE /api/auth/sessions` | list/revoke sessions (all but current) |
| `POST /api/auth/passkeys/{register,login}/{options,verify}`, `GET/DELETE /api/auth/passkeys[/:id]` | passkeys |
| `GET/PUT /api/thumbs/:etag/:size` | v2 thumbnails (owner/token read; owner or writable token write) |
| `POST /api/thumbs/generate` | build both v2 sizes on the server with the Images binding; errors (404/409/413/415/422/503) mean "generate in the browser" |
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

### 3.9 Building a slice

- **Routers:** `createRouter()` from `worker/hono.ts` (typed `AppEnv`). Each domain owns one file in
  `worker/routes/` that `worker/app.ts` already mounts; not-yet-ported routers are
  `placeholderRouter(...)` answering 501 `not_implemented` — replace the placeholder, keep the export
  name. `/share` and `/collect` are mounted without the authenticate middleware.
- **Context variables:** `c.get("principal")`, `c.get("flags")`, `c.get("token")`,
  `c.get("session")`, `c.get("requestId")`. Background work: `runInBackground(c, promise)`
  (`worker/middleware.ts`).
- **Guards** (`worker/core/auth`): `requireOwner(p, { tokenStatus? })`, `requireScope(p, "api" |
  "mcp" | "webdav")`, `requireWritable(p)`, `assertWithinRoot(p, key)`, `canSee(p, key)`,
  `apiUnauthorized(p)`. Typical mutation:

  ```ts
  const p = c.get("principal")
  requireScope(p, "api"); requireWritable(p)
  const key = expectKey(normalizeKey(url.searchParams.get("path")))
  assertWithinRoot(p, key)
  await new Storage(c.env.BUCKET).deleteTree(key)
  ```
- **Maintenance:** `registerMaintenance({ name, run: (env, ctx) => … })` from `worker/scheduled.ts`
  at module top level of the service; the daily cron runs every registered task.
- **Hosts:** `worker/core/hosts.ts` has the SITES_HOST/hostname/slug helpers and the cached custom
  domain lookup (`lookupCustomSiteSlug`, `invalidateCustomSiteSlug`).
- **Tests** (`worker/test/helpers.ts`): R2 storage is isolated per test *file* but shared between
  tests in a file, and isolate caches persist — call `useFreshState()` in every `describe` (wipes the
  bucket and caches before each test). `call(path, { json, cookie, headers })` goes through the
  real entry with `SELF.fetch`; `ownerBasic()`, `login()` (returns a Cookie header),
  `createToken(body)`, `seedLegacyToken(raw, extra)`, `putFile`, `putDir`, `bucket()`. Every call
  gets a fresh `CF-Connecting-IP` so rate limits do not leak between tests. Background writes
  (`waitUntil`) may land after the response — poll for them. The local R2 simulator ignores
  `uploadedBefore` on `put`.

## 4. Frontend

### 4.1 Stack

React 19 · Vite 8 · Tailwind v4 · shadcn/ui `base-luma` (Base UI primitives, `render` prop instead
of `asChild`) · lucide-react · TanStack Router (code-based routes) · TanStack Query · TanStack
Virtual · zustand · motion · sonner · cmdk · exifr · heic-to (lazy).

### 4.2 Structure

```
src/main.tsx              CSS, i18n catalog, feature registrations, legacy URL redirect, <App/>
src/app/
  App.tsx providers.tsx   QueryClient → Theme → I18n → Tooltip + Toaster → RouterProvider
  router.tsx              every route, typed search params, auth guard (`_app` layout route)
  i18n.ts                 registers every namespace (only file listing them)
  query-client.ts         singleton QueryClient (retry: network/5xx only)
  legacy-redirect.ts      `#/…` and `?p=` → real paths
  shell/                  AppShell, AppSidebar, Topbar, MobileTabBar, AccountMenu, StorageMeter,
                          NewMenu, CommandPalette, builtin-commands, FeatureHosts, nav, system pages
src/components/
  ui/                     shadcn base-luma components (CLI-managed; sonner/scroll-area/use-mobile patched)
  page.tsx                PageContainer, PageHeader, PlaceholderPage
  page-chrome.tsx         PageBreadcrumb / PageActions / PageTitle portals into the top bar
  file-action-menu.tsx    renders registered file actions into dropdown/context menus
  segmented-control.tsx   Luma segmented control (icon or text options)
  scroll-container.tsx    the shell's scroll element (virtualisation parent)
  theme-provider.tsx logo.tsx coming-soon-dialog.tsx
src/lib/
  api/                    client.ts (+ auth, config, tokens, files endpoint modules)
  i18n/                   core.ts (typed t, translate()), index.tsx (provider, useT), common.ts
  file-actions.ts         file action registry (below)
  commands.ts             palette registry + `useCommandPalette` / `openCommandPalette()`
  dialog-store.ts         `createDialogStore<Payload>()` for imperative dialogs
  prefs.ts                persisted preferences (zustand, key `davflare.prefs`)
  config.ts               `useFeatureFlags()`, config/usage query options
  format.ts paths.ts file-kind.ts storage.ts registry.ts utils.ts
src/features/<feature>/   index.ts (public surface), i18n.ts, register.ts, pages, components, hooks
src/features/registry.ts  imports every feature's register.ts once
```

Features may import from `@/lib`, `@/components`, `@/hooks` and their own folder. Cross-feature
imports go through the other feature's `index.ts`. `src/app` may import anything.

### 4.3 Routes

| Path | Page | Owner |
| --- | --- | --- |
| `/` | redirect → `/files` | app |
| `/files/$` | file browser; `_splat` is the decoded folder key (`/files/照片/2024`) | files |
| `/photos` | timeline of all photos/videos | media |
| `/recent` | recently opened | files |
| `/shares` · `/requests` · `/images` | shared links · file requests · image host | shares |
| `/sites` | published sites | sites |
| `/trash` | trash | trash |
| `/settings/{-$section}` | `appearance` (default) · `features` · `access` · `sessions` · `webdav` · `integrations` · `about` | settings |
| `/setup` | post-deploy checklist | settings |
| `/playground` | MCP playground | playground |
| `/login` | sign in (`?redirect=`) | auth |

Everything except `/login` sits under the pathless `_app` route, whose `beforeLoad` ensures
`["me"]` and redirects to `/login?redirect=<href>` when signed out. Files search params
(`validateFilesSearch`): `view` (`grid|list|photos`, overrides the saved view), `q`, `preview`.
Sort, order, density and the default view are preferences, not URL state. Trailing slashes are
never used. Legacy URLs are rewritten before the router starts: `#/a/b/` → `/files/a/b`,
`#/trash|shares|sites|images|settings|setup` → same path, `#/mcp` → `/playground`,
`?p=folder` → `/files/folder` (only when the hash is empty).

### 4.4 Extension points

These exist so feature slices never edit shared files:

- **File actions** (`@/lib/file-actions`): `registerFileAction({ id, group, label, icon?, shortcut?,
  order?, surfaces?, variant?, primary?, when?, run })`. Groups render in order `create · open ·
  share · transfer · organize · publish · info · danger` with separators. Surfaces: `context`
  (right-click / ⋯; item(s)), `selection` (multi-select bar), `toolbar` (top bar, no items;
  `primary` actions become buttons), `create` (the "New" menu in the sidebar, top bar, phone FAB
  and empty-space right-click). `run(ctx)` gets `{ folder, items, surface }`; thrown errors become
  toasts. Register in your feature's `register.ts`.
- **Commands** (`@/lib/commands`): `registerCommand`, `registerCommandGroup`, and
  `registerCommandProvider({ id, group, minQuery?, search(query, { signal }) })` for async results
  (debounced, cancelled). Built-ins: navigation, theme, language, sign out.
- **Page chrome** (`@/components/page-chrome`): `<PageBreadcrumb>`, `<PageActions>`, `<PageTitle>`
  portal into the top bar; `useDocumentTitle()`.
- **Imperative dialogs**: features expose `openXDialog(payload)` backed by
  `createDialogStore<Payload>()` and render one `<XHost/>` (mounted by `src/app/shell/FeatureHosts.tsx`).
- **Feature surfaces** (stubs until each slice lands; signatures are contracts):
  `media` — `openPreview({ item, items?, folder, origin? })`, `closePreview()`,
  `<FileThumbnail item size fallback className?>`, `<MediaHost/>`;
  `transfers` — `enqueueUpload({ folder, files, relativePaths? })`, `openUploadPicker({ folder,
  directory? })`, `useTransferSummary()`, `<TransfersIndicator/>` (top bar), `<TransfersHost/>`;
  `shares` — `openShareDialog(item)`, `<ShareDialog open onOpenChange target>`;
  `requests` — `openCollectDialog(folder)`, `<CollectDialog open onOpenChange folder>`;
  `paste` — `openPasteDialog(folder)`; `sites` — `openPublishDialog({ kind, sources, folder })` with
  `PublishKind = site|album|dir|docs|podcast|downloads|bookshelf|nav`;
  `files` — `useFolder`, `folderQueryKey`, `sortItems`, `FileIcon`, `FolderGlyph`;
  `settings` — `SETTINGS_SECTIONS`, `SettingsGroup` / `SettingsRow` (settings/components).

### 4.5 Data

TanStack Query owns server state. Keys in use: `["me"]` (session, `meQueryOptions`), `["config"]`,
`["usage"]`, `["folder", key]` (infinite `/api/list` pages of 500; remaining pages load in the
background and merge, so sorting is global). Reserve: `["stat", key]`, `["search", q]`,
`["photos", prefix]`, `["trash"]`, `["shares"]`, `["requests"]`, `["images"]`, `["sites"]`,
`["tokens"]`, `["sessions"]`. Mutations update caches optimistically and invalidate affected
folders. Write the cache with `xQueryOptions().queryKey` (typed keys). UI state lives in small
zustand stores; preferences persist under `davflare.prefs` (index.html reads `state.theme` before
first paint).

### 4.6 API client

`@/lib/api/client`: `apiFetch` / `apiJson` send `Accept: application/json` (the backend then
returns `{ error: { code, message } }`; legacy plain-text and `{ error: "code" }` bodies are mapped
too) and throw `ApiError { status, code, message, isNetwork }`. Any 401 (unless
`allowUnauthorized`) emits `sessionEvents.onExpired` → the shell clears `["me"]` and navigates to
`/login?redirect=…`. Web mode uses the session cookie (`credentials: "same-origin"`); media loads
natively from `fileUrl(key)` (`/webdav/` + encoded segments), `downloadUrl(key)`,
`thumbUrl(etag, size)` and `legacyThumbUrl(digest)` (`@/lib/paths`). **Embed mode**
(`configureApi({ mode: "embed", baseUrl, headers })`, for the extension drive view) sends an
explicit `Authorization` header with `credentials: "omit"`; media must then be fetched as blobs and
the router should be created with an in-memory history (`createAppRouter({ queryClient, history: createMemoryHistory(…) })`, as `src/embed/EmbedApp.tsx` does), so the extension page's URL never changes.

### 4.7 Media pipeline

- Grid thumbnails: `/api/thumbs/{etag}/grid`; on 404 the client first asks the server (`POST /api/thumbs/generate`, Images binding) and, when that fails or is unavailable, generates it in a Web Worker
  (`createImageBitmap` + `OffscreenCanvas` → WebP, aspect preserved; HEIC via lazy `heic-to`; video
  poster via `<video>` frame) and `PUT`s it back so every device benefits. v1 144 px thumbnails act
  as blurred placeholders while the v2 thumbnail loads. EXIF (`exifr`, header bytes via Range)
  feeds `/api/photos/meta` (date taken, dimensions, camera).
- Photos layout: justified rows from known aspect ratios, virtualised with TanStack Virtual.
- Lightbox: full-bleed dark viewer, shared-element open/close (motion `layoutId`), swipe/pinch/
  double-tap zoom, keyboard, filmstrip, info panel (EXIF), prefetch neighbours, `view` size first
  then original on zoom, video/audio native players with Range, PDF, text/code with editing
  (`PUT /webdav/…` + `If-Match`).

### 4.8 Design language — Luma

Luma is shadcn's macOS-Tahoe-inspired style without glass: rounded geometry, soft elevation,
generous spacing. Tokens live in `src/index.css`:

- Neutral Luma palette (oklch). The shell is an **inset** layout: chrome `--sidebar`
  (light 0.972 / dark 0.12) with the content on a raised panel (`--background`, `shadow-panel`).
  Elevated surfaces are lighter in dark mode.
- Brand `--brand` Davflare orange — light `oklch(0.665 0.19 46)` (≥3:1 on white, for rings,
  indicators, progress), dark `oklch(0.745 0.165 55)`; text-safe `--brand-strong` (light
  `oklch(0.545 0.165 42)`, ≥4.5:1); tints `--brand-soft`, `--selection`, `--selection-ring`.
  Use it for the logo, active navigation icons, selection and progress only — primary actions stay
  neutral (`bg-primary`, near-black / near-white).
- File-kind tints `--kind-{folder,image,video,audio,pdf,doc,sheet,slides,archive,code,text,font,
  other}` → `text-kind-*`, `bg-kind-*/10`. Never hard-code colours in components (illustrations
  such as the theme previews are the only exception).
- Elevation: `shadow-card`, `shadow-card-hover`, `shadow-float`, `shadow-panel` (layered, low
  alpha; dark mode adds a hairline inner ring). Prefer them over borders.
- Radius from `--radius` (0.625rem): pills `rounded-full`/`rounded-4xl` for buttons and controls,
  `rounded-2xl` tiles, `rounded-3xl` cards and groups, `rounded-4xl` dialogs.
- Type: Inter Variable (`cv11`, `ss03`) with CJK fallback (PingFang SC → Hiragino Sans GB →
  Microsoft YaHei → Noto Sans SC). `text-display` for page titles (tight tracking), `numeric`
  (tabular, slashed zero) for sizes/dates/counters, weights 400/500/600.
- Motion: `ease-out-strong`, `ease-in-out-strong`, `ease-drawer`; 150–250 ms; press feedback
  (`active:scale-[0.985]` on cards); hover effects behind the `hover-device:` variant; no animation
  on keyboard-summoned UI (the ⌘K palette opens instantly); reduced motion collapses durations.
- Responsive: sidebar ≥ md (collapsible to icons, ⌘B); phones get the bottom tab bar (Files,
  Photos, New, Shared, More), drawers for menus, safe-area padding (`pb-safe`).
- Accessibility: AA contrast in both themes, `focus-visible` rings, real `a`/`button` elements,
  labelled icon buttons, `aria-live` status text, skip link to the content panel.

### 4.9 i18n

Each feature owns `src/features/<f>/i18n.ts` (`defineMessages({ key: { zh, en } })`; values are
`{var}` templates or functions for plurals). `src/app/i18n.ts` registers namespaces and augments
`I18nRegister`, so `t("files.emptyTitle")` is checked at compile time. `useT()` / `useLocale()` in
components, `translate()` outside React. Default language follows the browser (`zh*` → Chinese),
the user override persists; dates/numbers via `Intl` (`@/lib/format`). No user-visible string
literals in components.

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
