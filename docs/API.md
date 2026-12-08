# Davflare Open API

[English](API.md) | [中文](API.zh-CN.md)

← [README](../README.md)

Contracts live in [`shared/api/*.ts`](../shared/api/) (the comment at the top of each file lists endpoints, status codes and shapes); this page is the guide. Examples use `<apiKey>` for an access token and `<your-domain.com>` for your drive.

## Authentication

A request is authenticated by the first of these that is present:

| Method | Who uses it | Notes |
| --- | --- | --- |
| Session cookie (`__Host-df_session`, `df_session` on plain HTTP) | The web app and `/playground` | Created by `POST /api/auth/login` or a passkey. HttpOnly, `SameSite=Lax`, 30-day sliding expiry. Unsafe methods (`POST PUT PATCH DELETE` and the WebDAV verbs) must carry a same-origin `Origin` (or `Referer`), else **403** `csrf`. |
| `Authorization: Basic` with the owner's `WEBDAV_USERNAME` / `WEBDAV_PASSWORD` | Scripts, `curl -u` | Full owner access. |
| `Authorization: Basic` with **an access token as the password** (any username) | WebDAV clients, per-device passwords | The token's scopes, read-only flag and folder limit apply. |
| `Authorization: Bearer <apiKey>` or `X-Api-Key: <apiKey>` | Scripts, `davflare-cli`, PicGo, MCP clients | An access token. |

**Access tokens** (Settings → Access tokens, or `/api/keys`) are `fd_…` strings; only their SHA-256 is stored and the key is shown once. Each token has:

- **scopes**: `api` (the Open API below), `mcp` (`/mcp`), `webdav` (`/webdav`). Keys created before v2 have `api` + `mcp`. A token without the needed scope gets **403**.
- **readOnly**: every write is refused (**403** `read_only`).
- **root**: a folder the token is confined to; everything outside it does not exist for the token (**403** `outside_root` on writes, not-found on reads, omitted from listings).
- **expiry**: optional; an expired token gets **401**.
- **kind**: `api` or `device` (a `device` token defaults to the `webdav` scope and is grouped under "WebDAV devices" in the UI).

Owner-only endpoints (marked "owner" below) answer **401** to tokens. Missing or invalid credentials answer **401**.

If the **API Key** feature switch is off, tokens of every kind are rejected (**401**); sessions and owner Basic keep working. **MCP requires both the MCP and API Key switches**: otherwise `/mcp` answers **404**, for everyone. See [deploy.md](./deploy.md#feature-switches).

**Rate limits**: sign-in and passkey attempts (10 per minute per IP, **429** with `Retry-After`), share extract-code guesses, file-request uploads and site passwords are limited at the edge.

**Errors**: every `/api/*` error has a stable `code` (`shared/api/errors.ts`). Send `Accept: application/json` to get `{"error":{"code","message"}}`; any other client gets the message as `text/plain` (the legacy bodies, some of them Chinese). Status codes are the same either way. Internal `_$flaredrive$/` keys are rejected with **400**. Recursive operations (move, copy, delete, trash a tree) refuse trees of more than 3000 objects with **400** `too_many_objects` before changing anything; batch such work.

## Endpoint reference

| Endpoint | Auth | What it does |
| --- | --- | --- |
| `GET /api/health` | none | `{ "ok": true }` |
| `POST /api/auth/login` | none (rate-limited) | `{username,password}` → session cookie. **401** `invalid_credentials`, **403** `not_configured` (secrets unset), **429** |
| `POST /api/auth/logout`, `GET /api/auth/me` | session / owner | Sign out; who am I (`via: "session"` or `"basic"`) |
| `GET /api/auth/sessions`, `DELETE /api/auth/sessions/:id`, `DELETE /api/auth/sessions` | owner | List sessions, revoke one (204 / 404), revoke all others (`{revoked}`) |
| `POST /api/auth/passkeys/register/{options,verify}` | owner session | Register a passkey (**403** `session_required` for Basic and tokens) |
| `POST /api/auth/passkeys/login/{options,verify}` | none (rate-limited) | Passkey sign-in; `verify` answers like `/api/auth/login` |
| `GET /api/auth/passkeys`, `PATCH`/`DELETE /api/auth/passkeys/:id` | owner | List, rename `{name}`, delete |
| `GET /api/keys`, `POST /api/keys`, `DELETE /api/keys?id=` | owner | Manage access tokens. `POST` takes `{name, expiresInHours?, scopes?, readOnly?, root?, kind?, key?}` and returns the summary plus the raw `key` once |
| `GET /api/config`, `PATCH /api/config` | owner (tokens: 401 / 403) | Feature switches plus `username`, `publicRead`, `sitesHost` and `trashRetentionDays` (v2; negative = never purged). `PUT` is an alias of `PATCH` |
| `GET /api/setup` | owner | Post-deploy checks (see [deploy.md](./deploy.md#post-deploy-check-setup)) |
| `GET /api/usage[?refresh=1]` | owner | v2: `{objects, bytes, internalObjects, internalBytes, updatedAt}`, cached for an hour |
| `GET /api/list` | owner, `api` | Folder listing: `path`, `limit` 1-1000 + `cursor`, `media=1` (v2) adds `media: {w,h,taken?}` where the photo index knows the file. v2 items also carry `contentType`, `thumbnail`, `mtime` |
| `GET /api/stat`, `GET /api/download` | owner, `api` | Metadata; bytes (`Range` → 206) |
| `GET /api/file-link?path=` | owner | v2.1: `{url, expiresAt}` — a read-only link to one file (`/webdav/{key}?exp=…&sig=…`) that works without credentials for one to two hours, with `Range`. For players that cannot send credentials (the browser extension streams video, audio and PDFs through it). Only `GET`/`HEAD` of that file; a changed or expired link is **403** `link_invalid`; changing `WEBDAV_PASSWORD` revokes every link |
| `POST /api/mkdir`, `/api/rename`, `/api/copy`, `/api/backup`; `DELETE /api/delete` | owner, writable `api` | See below |
| `GET /api/search?q=&limit=&cursor=&prefix=&match=` | owner, `api` | `match`: none (substring of the key), `name` (exact file name), `filename` (substring of the file name). Pages stop at exactly `limit` (1-500); follow `nextCursor` while `hasMore` |
| `POST /api/counts {paths}` | owner | Direct child counts per folder |
| `GET /api/archive?path=`, `POST /api/archive {keys, base?}` | owner, `api` | Zip stream (ZIP64, exact `Content-Length`, at most 8000 entries, else **400** `too_many_objects`) |
| `POST`/`PUT`/`DELETE /api/upload` | owner, writable `api` | Single and multipart uploads; header `X-File-Mtime` (ms) stores the original modification time |
| `GET`/`POST`/`DELETE /api/trash` (`POST ?action=restore`) | owner, `api` (writes: writable) | Items are `{trashKey, originalKey, name, deletedAt, size, isDir?, pending?}`. `isDir` marks a deleted folder; `pending` is true while a move is still running (still restorable) |
| `GET`/`POST`/`DELETE /api/shares` | owner, `api` | Share links |
| `GET`/`POST`/`PATCH`/`DELETE /api/collects` | owner, `api` | File-request links |
| `GET`/`POST`/`DELETE /api/images`, `GET /api/images/{id}/raw` | owner, `api` | Image host; `/raw` (v2) serves the bytes to the owner's gallery even without `SITES_HOST`. All **404** while the Image host switch is off |
| `GET`/`POST`/`DELETE /api/sites` | owner, `api` | Sites; see [sites.md](./sites.md) |
| `GET /api/thumbs/:etag/:size` | owner, `api` | v2 thumbnail (`size` is `grid` or `view`); `304` supported, **404** until generated |
| `PUT /api/thumbs/:etag/:size` | owner, writable `api` | Store a browser-made thumbnail (`X-Thumb-Width`, `X-Thumb-Height`; tokens also send `X-Source-Key`) → 204 |
| `POST /api/thumbs/generate {key, etag?}` | owner, writable `api` | v2: build both sizes on the server with Cloudflare Images. **404** missing, **409** `stale_source`, **413** `too_large` (over 20 MiB), **415** `unsupported_media`, **422** `thumb_failed`, **503** `thumbs_unavailable` (no binding, or the monthly free quota is spent). Every error means "generate it in the browser instead" |
| `GET /api/photos?prefix=&cursor=&limit=` | owner, `api` | v2: every image and video under `prefix` (default the whole drive or the token's root), merged with the photo index. `limit` (1-1000, default 500) counts objects **scanned**, so a page can hold fewer items; follow `nextCursor` until it is absent |
| `POST /api/photos/meta {dir, entries}` | owner, writable `api` | v2: merge photo metadata (at most 1000 entries) → `{updated}` |
| `POST /mcp` | owner, `mcp` | See [MCP](#mcp) |

Public (no auth): `/share/{token}`, `/collect/{token}`, `https://<SITES_HOST>/{slug}/…`, `https://<SITES_HOST>/i/{id}`.

### Upload

Default `POST /api/upload` uniqueNames collisions (`name (2).ext`). Add `?overwrite=1` (or `true`) to PUT/replace the same path + filename.

```bash
# multipart
curl -X POST "https://<your-domain.com>/api/upload?path=folder/" \
  -H "Authorization: Bearer <apiKey>" \
  -F "file=@photo.jpg"

# also accepts X-Api-Key, or a raw body with X-File-Name
curl -X POST "https://<your-domain.com>/api/upload?path=docs/" \
  -H "X-Api-Key: <apiKey>" \
  -H "X-File-Name: notes.txt" \
  --data-binary @notes.txt

# overwrite upload
curl -X POST "https://<your-domain.com>/api/upload?path=folder/&overwrite=1" \
  -H "Authorization: Bearer <apiKey>" \
  -F "file=@photo.jpg"
```

Single-request uploads must stay under 100 MB (**HTTP 413** otherwise); a raw body without `Content-Length` is accepted, and `X-File-Mtime: <ms since epoch>` stores the original modification time. Parent folders are created as needed. Larger files use the multipart API (every part except the last at least 5 MiB, at most 10,000 parts; the web app uses 50 MiB parts):

```bash
# 1) create
curl -X POST "https://<your-domain.com>/api/upload?uploads&path=folder/big.bin" \
  -H "Authorization: Bearer <apiKey>"
# → 201 { key, uploadId }

# 2) upload each part (≤100MB per request, partNumber 1..10000)
curl -X PUT "https://<your-domain.com>/api/upload?path=folder/big.bin&uploadId=<id>&partNumber=1" \
  -H "Authorization: Bearer <apiKey>" \
  --data-binary @part1.bin
# → 200 { partNumber, etag }

# 3) complete with the collected parts (order matters)
curl -X POST "https://<your-domain.com>/api/upload?path=folder/big.bin&uploadId=<id>" \
  -H "Authorization: Bearer <apiKey>" \
  -H "Content-Type: application/json" \
  -d '{"parts":[{"partNumber":1,"etag":"..."},{"partNumber":2,"etag":"..."}]}'

# abort an unfinished upload
curl -X DELETE "https://<your-domain.com>/api/upload?path=folder/big.bin&uploadId=<id>" \
  -H "Authorization: Bearer <apiKey>"
```

### List, download, mkdir

The same keys can list a folder and download each file. Single-file download stays on `/api/download`. To zip a folder **without** creating a public share link, use authenticated `/api/archive` (or the MCP `zip` tool). Directory shares still work when you want a link.

```bash
# Depth-1 list (empty path = root). Does not recurse.
curl "https://<your-domain.com>/api/list?path=folder/" \
  -H "Authorization: Bearer <apiKey>"

# download each item where isDir is false
curl -L "https://<your-domain.com>/api/download?path=folder/notes.txt" \
  -H "Authorization: Bearer <apiKey>" \
  -o notes.txt

# also accepts X-Api-Key
curl -L "https://<your-domain.com>/api/download?path=folder/notes.txt" \
  -H "X-Api-Key: <apiKey>" \
  -o notes.txt

# zip a folder (or single file) — streams application/zip; no public share link
curl -L "https://<your-domain.com>/api/archive?path=folder/" \
  -H "Authorization: Bearer <apiKey>" \
  -o folder.zip

# multi-select zip (same body the web UI uses)
curl -X POST "https://<your-domain.com>/api/archive" \
  -H "Authorization: Bearer <apiKey>" \
  -H "Content-Type: application/json" \
  -d '{"keys":["folder/a.txt","folder/sub/"]}' \
  -o archive.zip
```

`GET /api/list` returns `{ items: [{ key, name, size, isDir, uploaded, etag }] }` for the current folder only. Files always include numeric `size`, ISO `uploaded` (and alias `updated`), and R2 `etag`. v2 adds optional `contentType`, `thumbnail` (v1 digest), `mtime` (logical modification time) and, with `media=1`, `media: { w, h, taken? }`. Delimited-prefix folders have `isDir: true`, `size: 0`, and `uploaded: null` (unknown; no fake mtime). Nested folders: call `/api/list` again with that item's `key`. If `path` is a file, the list API returns **400** and tells you to use `/api/download`. Missing folder: **404**. Bad/expired key: **401**. Large folders: add `limit=1..1000` (plus `cursor` from the previous response) for paged reads — the response then carries `nextCursor` while more pages remain.

`GET /api/download` `path` is the object key. **HTTP 200** streams the file (`Content-Type` from R2 or `application/octet-stream`, `Content-Disposition: attachment`). Missing/empty path or a directory/prefix folder returns **400**; unknown object **404**; bad/expired key **401**. Internal `_$flaredrive$/` keys are rejected.

`GET /api/archive?path=` zips one folder or file with the same credentials. **HTTP 200** streams `application/zip`. Folder keys strip the folder prefix inside the zip (same as directory shares). Missing path **400**; unknown path **404**; bad/expired key **401**. Internal `_$flaredrive$/` keys are rejected. `POST /api/archive` with `{ "keys": [...] }` packs multiple selections (web UI multi-download); same auth and internal-key rules. Optional `"base": "folder/"` (the folder the selection lives in) makes entry paths relative to it and names the zip `<folder>.zip`; without it entries keep full keys and the name is `archive.zip`. Zip entries are marked as made on Unix with UTF-8 names (bit 11), so Linux `unzip` shows non-ASCII (e.g. Chinese) names correctly. Entry times are each object's upload time, stored as an Info-ZIP extended timestamp (`0x5455`, UTC) so `unzip` / `zipinfo` / 7-Zip / macOS show local time; the legacy DOS time field is written in UTC (tools that ignore `0x5455`, e.g. Windows Explorer, show UTC).

Create folders from scripts (parents are auto-created):

```bash
# JSON body or ?path= both work. 201 created / 200 already exists / 409 same-name file
curl -X POST "https://<your-domain.com>/api/mkdir" \
  -H "Authorization: Bearer <apiKey>" \
  -H "Content-Type: application/json" \
  -d '{"path":"folder/sub"}'
```

### Backup, rename, delete

```bash
# conflict backup: rename remote to name.conflict-YYYYMMDDTHHMMSS.ext (UTC)
curl -X POST "https://<your-domain.com>/api/backup?path=folder/notes.txt" \
  -H "Authorization: Bearer <apiKey>"

# rename (409 if `to` exists unless overwrite=1; directories move recursively, no overwrite)
curl -X POST "https://<your-domain.com>/api/rename" \
  -H "Authorization: Bearer <apiKey>" \
  -H "Content-Type: application/json" \
  -d '{"from":"folder/old.txt","to":"folder/new.txt"}'

# delete a file only
curl -X DELETE "https://<your-domain.com>/api/delete?path=folder/notes.txt" \
  -H "Authorization: Bearer <apiKey>"

# soft delete (goes to the recycle bin, restorable; works for directories too)
curl -X DELETE "https://<your-domain.com>/api/delete?path=folder/notes.txt&soft=1" \
  -H "Authorization: Bearer <apiKey>"

# delete a whole directory recursively (≤3000 objects per call)
curl -X DELETE "https://<your-domain.com>/api/delete?path=folder/sub" \
  -H "Authorization: Bearer <apiKey>"
```

`/api/rename` and `/api/delete` accept directories — rename moves the whole tree, delete removes it recursively (hard delete unless `soft=1`). `/api/backup` on a directory renames the whole tree to `name.conflict-<UTCstamp>`. Operations covering more than 3000 objects return **400** `too_many_objects` and must be batched.

### Shares

`POST /api/shares` accepts a folder key too, with or without a trailing slash (`"folder"` and `"folder/"` are the same share target, like `/api/archive`). Like file shares, opening the plain link shows the landing page (marked "Folder (zip download)"); its download button — or `GET /share/<token>?download=1` directly — streams the whole tree as a zip rooted at the folder (extract code and expiry apply as usual). Share management (`GET`/`POST`/`DELETE /api/shares`) accepts the owner (session or Basic) and tokens with the `api` scope, so scripts and MCP can create/list/revoke shares. A token with a `root` only sees, creates and revokes shares inside it. In `GET /api/shares`, each file share also carries `target`: the file as `GET /api/stat` would describe it, or `null` once the file is gone (folder shares have no `target`), so a client listing shares needs no request per share.

`GET /share/<token>` (no auth) returns a **server-rendered landing page** (light/dark via `prefers-color-scheme`, language via `Accept-Language`): file name, type, size, shared time; media/PDF and non-plain `text/*` keep zero-JS preview (`<img>` / `<video>` / `<audio>` / `<iframe>`); **`text/plain` gets a monospace `<pre>` preview plus one-click copy** (truncated around 512 KiB — use `?download=1` for the full file). The download button still points at `?download=1`. The web **Quick paste** UI is just: write a `.txt` then `POST /api/shares` — no new endpoint. Query params on the same URL:

- `?download=1` — raw bytes with `Content-Disposition: attachment` (ASCII `filename=` fallback plus UTF-8 `filename*`, so `curl -OJ` saves under the file name instead of the token; folders are named `<folder>.zip`). **Scripts that used to download from the plain share link must switch to this** — for files *and* folders (a folder returns `application/zip`; `?raw=1` on a folder also returns the zip, since folders have no preview).
- `?raw=1` — raw bytes inline (`Content-Disposition: inline`) for preview-safe types (image / video / audio / PDF / text); other types still download as an attachment. The response keeps the existing hardening — `Content-Security-Policy: sandbox`, `X-Content-Type-Options: nosniff` — and honors `Range` (video seeking / resumable downloads).

Extract-code gating is unchanged and applies to the landing page and both params: the legacy `?code=` query keeps working, the form POST sets a Path-scoped `HttpOnly` cookie, and links rendered on the landing page inherit `?code=` so previews work from old-style links. Expired → **410**, revoked/missing → **404**, wrong code → **403** form.

### File request links (anonymous upload)

A file request link lets anyone with the link upload into **one folder** without being able to see, list or download anything. It is a separate, write-only token type: records live in `_$flaredrive$/collects/<token>.json` (shares live in `_$flaredrive$/shares/`), so a collect token never works on `/share/…` and a share token never works on `/collect/…`.

Management (owner or `api` token, like shares):

```bash
# create (folder must exist; not under sites/ or the internal prefix; folder path ≤ 774 UTF-8 bytes). Default and maximum expiry: 168 h (7 days)
curl -X POST "https://<your-domain.com>/api/collects" \
  -H "Authorization: Bearer <apiKey>" -H "Content-Type: application/json" \
  -d '{"folder":"inbox/homework","expiresInHours":72,"note":"Please upload this week'"'"'s homework"}'
# → 201 { token, url: "https://<your-domain.com>/collect/<token>", status, usage, limits, ... }

curl "https://<your-domain.com>/api/collects" -H "Authorization: Bearer <apiKey>"             # list
curl -X PATCH "https://<your-domain.com>/api/collects?token=<token>" \
  -H "Authorization: Bearer <apiKey>" -H "Content-Type: application/json" -d '{"disabled":true}'  # disable (one-way)
curl -X DELETE "https://<your-domain.com>/api/collects?token=<token>" -H "Authorization: Bearer <apiKey>"  # delete the link (received files stay)
```

Disabling or deleting a link aborts its in-flight uploads.

Anonymous side (no auth, the token is the credential): `GET /collect/<token>` renders the upload page (one small inline script for chunking, CSP-nonce'd). The page drives:

| Endpoint | Body | Notes |
| --- | --- | --- |
| `POST /collect/<token>/create` | `{ name, size, type }` | → `{ uploadId, partSize: 10485760, partCount }`. Checks expiry/disabled, 100 MiB per file, 200 files and 2 GiB per link (counting in-flight uploads), ≤10 concurrent uploads (an upload with no new part for about 1 hour, or started over 24 hours ago, stops counting and is aborted), target folder still exists. |
| `PUT /collect/<token>/part?uploadId=&partNumber=` | raw bytes | `Content-Length` required (411); >10 MiB → 413; every part except the last must be exactly 10 MiB, the last exactly the remainder. `uploadId` must have been created by **this** token (else 404). |
| `POST /collect/<token>/complete` | `{ uploadId, parts }` | Re-checks limits with the actual size, then stores the file directly in the target folder under a server-chosen name. → `{ ok, size, remainingFiles, remainingBytes }` (the final name is **not** returned). |
| `POST /collect/<token>/abort` | `{ uploadId }` | → 204. Allowed even after expiry/disable. |

Errors are `{ "error": "<code>" }` (`not_found` 404, `expired`/`disabled`/`folder_gone` 410, `file_too_large`/`too_many_files`/`quota_exceeded`/`part_too_large` 413, `too_many_pending` 429, `busy` 503 …). Names are sanitized (last path segment only, control/bidi/invisible characters stripped, leading dots removed, `%XX` escapes and Windows-reserved characters replaced with `_`, capped at 180 characters / 240 UTF-8 bytes) and never overwrite: `a.txt` → `a-2.txt` → `a-3.txt`. Content types other than a passive allow-list (images, audio/video, PDF, plain text, archives, Office) are stored as `application/octet-stream`.

### Copy, stat, search

```bash
# copy a file (409 if `to` exists unless overwrite=1; directories are not supported)
curl -X POST "https://<your-domain.com>/api/copy" \
  -H "Authorization: Bearer <apiKey>" \
  -H "Content-Type: application/json" \
  -d '{"from":"folder/a.txt","to":"folder/b.txt"}'

# object metadata (kind file/directory, size, etag, uploaded, contentType)
curl "https://<your-domain.com>/api/stat?path=folder/a.txt" \
  -H "Authorization: Bearer <apiKey>"

# search all objects by filename substring (cursor pagination)
curl "https://<your-domain.com>/api/search?q=notes&limit=100" \
  -H "Authorization: Bearer <apiKey>"
```

`GET /api/download` sends `Accept-Ranges: bytes` and honors a single `Range` header with **206** responses, so resumable/chunked downloads work with plain HTTP clients.

### Feature flags and image host

```bash
# owner only
curl "https://<your-domain.com>/api/config" \
  -u "$WEBDAV_USERNAME:$WEBDAV_PASSWORD"

# PATCH is owner only — tokens are rejected (403)
curl -X PATCH "https://<your-domain.com>/api/config" \
  -u "$WEBDAV_USERNAME:$WEBDAV_PASSWORD" \
  -H "Content-Type: application/json" \
  -d '{"webdav":false,"imageHost":true}'
```

Image host (owner or `api` token, same as `/api/sites`; public bytes are on `SITES_HOST`, not the drive origin):

```bash
# list
curl "https://<your-domain.com>/api/images" -u "$WEBDAV_USERNAME:$WEBDAV_PASSWORD"

# upload (raw body + X-File-Name, or multipart field file)
curl -X POST "https://<your-domain.com>/api/images" \
  -u "$WEBDAV_USERNAME:$WEBDAV_PASSWORD" \
  -H "X-File-Name: shot.png" \
  --data-binary @shot.png

# delete
curl -X DELETE "https://<your-domain.com>/api/images?id=<id>" \
  -u "$WEBDAV_USERNAME:$WEBDAV_PASSWORD"
```

Public URL: `https://<SITES_HOST>/i/{id}`. SVG responses use `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`.

Markdown editors: Settings → **Image host clients** exports ShareX `.sxcu` and a Typora curl one-liner (placeholder `YOUR_API_KEY`). PicGo / PicList: [`picgo-plugin-davflare`](../picgo-plugin-davflare/). See [sites.md](./sites.md#markdown-image-host-in-10-minutes).

### Sessions, tokens, trash, photos

```bash
# sign in from a script and keep the cookie (the web app does the same)
curl -c jar.txt -X POST "https://<your-domain.com>/api/auth/login" \
  -H "Content-Type: application/json" -H "Origin: https://<your-domain.com>" \
  -d '{"username":"…","password":"…"}'

# create a read-only WebDAV device password limited to one folder, valid for 30 days (owner only)
curl -X POST "https://<your-domain.com>/api/keys" -u "$WEBDAV_USERNAME:$WEBDAV_PASSWORD" \
  -H "Content-Type: application/json" \
  -d '{"name":"My phone","kind":"device","readOnly":true,"root":"photos","expiresInHours":720}'
# → { id, name, scopes: ["webdav"], readOnly: true, root: "photos", key: "fd_…" }   (key shown once)

# trash
curl "https://<your-domain.com>/api/trash" -H "Authorization: Bearer <apiKey>"
curl -X POST "https://<your-domain.com>/api/trash?action=restore" -H "Authorization: Bearer <apiKey>" \
  -H "Content-Type: application/json" -d '{"trashKeys":["<trashKey>"]}'
# → [{ trashKey, status: "restored" | "conflict" | "error", message? }]
curl -X DELETE "https://<your-domain.com>/api/trash" -H "Authorization: Bearer <apiKey>" \
  -H "Content-Type: application/json" -d '{"all":true}'      # empty the trash → 204

# every photo and video under a folder, in key order; follow nextCursor
curl "https://<your-domain.com>/api/photos?prefix=photos&limit=500" -H "Authorization: Bearer <apiKey>"

# build thumbnails on the server (Cloudflare Images); any error → generate in the browser instead
curl -X POST "https://<your-domain.com>/api/thumbs/generate" -H "Authorization: Bearer <apiKey>" \
  -H "Content-Type: application/json" -d '{"key":"photos/a.jpg","etag":"<etag without quotes>"}'
```

Trash retention is `trashRetentionDays` from `GET /api/config` (deploy variable `TRASH_RETENTION_DAYS`). Expired entries are purged when the trash is listed and by the daily cron.

### MCP

`POST /mcp` is a Streamable HTTP MCP endpoint that answers with plain JSON (no SSE, no sessions). The 25 tools call the same services as the Open API.

**Auth.** Any of: `Authorization: Bearer <apiKey>` or `X-Api-Key` with a token that has the `mcp` scope, HTTP Basic (owner credentials, or a token as the password), or the owner's session cookie (that is how `/playground` signs in; it must send a same-origin `Origin`). No credentials or a bad token: **401**. A token without the `mcp` scope: **403**. MCP or API Key switch off: **404**.

**Transport.**

- One JSON-RPC 2.0 message, or a **batch** (array, at most 50 messages, answered in order). A body of only notifications or responses gets **202** with no body.
- Methods: `initialize`, `ping`, `tools/list`, `tools/call`; notifications are accepted and ignored. `tools/call` takes `arguments` as an object (a JSON string is tolerated).
- Protocol versions: `2025-11-25`, `2025-06-18`, `2025-03-26`, `2024-11-05`. `initialize` echoes the requested version when supported, otherwise the newest. Clients on `2025-06-18` or newer send the negotiated version in an `MCP-Protocol-Version` header; a version this server does not speak is a **400** with a JSON-RPC error (`-32600`, `data.supported` lists the versions). A missing header is fine (older clients), and `initialize` is exempt because the version is negotiated there.
- **413** (with a JSON-RPC error) when the body is over 40 MiB. `OPTIONS` answers 204 with permissive CORS; other methods answer 405.

**Results.** Each result is one text block holding the same JSON the Open API returns. Failures set `isError: true` with a text message. Clients that send `MCP-Protocol-Version: 2025-06-18` or newer also get `structuredContent` (the parsed object, for results up to 1 MiB of JSON).

**Tools** (`tools/list` gives each one a `title`, input schema and `annotations`: `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`; the tools that publish content, `share_create`, `publish_site` and `image_upload`, are marked open-world):

| Group | Tools |
| --- | --- |
| Files | `list`, `stat`, `search`, `mkdir`, `upload`, `download`, `zip`, `move`, `copy`, `delete` |
| Sharing and trash | `share_create`, `share_list`, `share_revoke`, `trash_list`, `trash_restore`, `trash_empty` |
| Sites and images | `sites_list`, `sites_config`, `sites_delete`, `publish_site`, `image_upload`, `image_list`, `image_delete` |
| Agents | `pull`, `push` |

Behavior worth knowing:

- **Sizes.** `upload` takes `content` as `utf8` text or `base64`. Up to 1 MiB it is a normal upload (`overwrite: true` replaces, otherwise a taken name becomes `name (2).ext`); above 1 MiB it is sent as a multipart upload automatically and always replaces. Cap: 25 MB per upload. `download` and `zip` return inline up to 1 MiB; above that pass `part=1,2,…` (and optionally `partSize`) to page base64 slices; `zip` is capped at 25 MB.
- **Content type** of an upload comes from the file name's extension (text types get `charset=utf-8`), `application/octet-stream` when unknown.
- **`delete`** moves to the trash unless `hard: true`. Undo with `trash_list` / `trash_restore`; `trash_empty` clears permanently.
- **`publish_site {slug, source}`** (v2) publishes a drive folder as a plain static site, the same as `POST /api/sites {slug, source}`: it copies the folder's files, **removes files an earlier publish of that slug wrote that are no longer in the source**, removes generated-site manifests (an album, directory, docs, podcast, downloads or bookshelf site becomes a plain site), keeps the SPA / password / hostname settings, and returns `{slug, source, copied, files: [{from, to}], sitesHost}`. It is refused when the Sites switch is off.
- **`pull` / `push`** work on the `agents/` tree ([agents.md](./agents.md)). `pull` inlines at most **8 MiB** in total; files over 1 MiB carry their first page, and files that no longer fit are listed with a `note` (read them with `download`). `push` validates every file (path, content, `mcp.json` placeholders, 25 MB total) **before** writing any.
- **Read-only tokens** see only the reading tools in `tools/list` (those with `readOnlyHint: true`); a writing tool called anyway answers a tool error ("This token is read-only") before anything changes. **Tokens with a `root`** see nothing outside it: reads answer not-found, listings leave other folders out (`trash_restore` of an entry outside answers "回收站项目不存在", like a missing one), writes are refused; the image host tools are unavailable to them.
- Image tools (`image_*`) answer a tool error while the Image host switch is off.

```bash
# initialize
curl -X POST "https://<your-domain.com>/mcp" \
  -H "Authorization: Bearer <apiKey>" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{}}}'

# tools/list and a call, as one batch
curl -X POST "https://<your-domain.com>/mcp" \
  -H "Authorization: Bearer <apiKey>" \
  -H "Content-Type: application/json" \
  -H "MCP-Protocol-Version: 2025-11-25" \
  -d '[{"jsonrpc":"2.0","id":2,"method":"tools/list"},
       {"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"list","arguments":{"path":""}}}]'
```

Cursor (`mcp.json`; use an environment placeholder rather than a literal key):

```json
{
  "mcpServers": {
    "davflare": {
      "url": "https://<your-domain.com>/mcp",
      "headers": {
        "Authorization": "Bearer ${env:DAVFLARE_API_KEY}"
      }
    }
  }
}
```

Settings → Integrations → **AI assistants** exports this for Cursor, Claude Desktop (bridged with `mcp-remote`, because Claude Desktop only runs local processes) and Claude Code (`claude mcp add-json`).

### Expiring share from chat

1. Ask the agent to call `share_create` on a file or folder path, with `expiresInHours=24` (optional `extractCode`).
2. Forward the returned share `url` (path `/share/{token}`): it opens the landing page with a download button; for a direct download (e.g. `curl -OJ`) append `?download=1` (folders arrive as a zip).
3. Manage with `share_list` / `share_revoke` (pass the `token`).

### Zip a folder from chat (pull back locally)

1. Ask the agent to call `zip` on a folder path (no `share_create`, no public link).
2. Small archives (up to 1 MiB) come back as base64: decode and save as `.zip`.
3. Larger ones: pass `part=1`, `part=2`, … (optional `partSize`) and concatenate the base64 slices; or `curl` `GET /api/archive?path=` with your token.

### Recover a mistaken delete from chat

1. Soft-deleted via `delete` (default): the file is in the trash.
2. Call `trash_list` to see `trashKey` / `originalKey`.
3. Call `trash_restore` with that `trashKey` to put it back.
4. Or `trash_empty` to permanently clear the trash.

### Try MCP from the browser

Open `/playground` (signed in as the owner it uses your session — in the browser extension's drive view, the extension's saved credentials; or paste an access token), run **List tools** and try a read-only tool such as `list`, then copy the Cursor `mcp.json` when both work. The playground is a page of the web app; it has no separate endpoint.

1. Leave **API Key**, **MCP** and **Sites** on in Settings → Features, and create a token with the MCP permission (Settings → Access tokens).
2. Paste the config above into Cursor's `mcp.json`, or use Settings → Integrations → AI assistants.
3. Open this repo's [`agents/examples/hello-site/`](../agents/examples/hello-site/) and tell the agent to follow `SKILL.md` (it uses only `publish_site` and an optional `image_upload`).
4. When it finishes you get `https://<SITES_HOST>/hello/`.

### Agent layouts

Skills / rules / MCP snippets: `agents/{global|{agent}|{agent}/{project}}/{skills|rules|mcp}/`. The MCP `pull` / `push` tools walk this tree (or use the web UI). Merge: project > agent > global. Do not store raw keys in `mcp.json`. Full convention: [agents.md](./agents.md).

### Bidirectional sync recipe

Local wins; backup remote on conflict. Same credentials as upload. The WebDAV protocol is unchanged.

1. List with `GET /api/list` and compare local mtime/size/etag vs remote `uploaded` / `size` / `etag`.
2. Local-only new/changed → `POST /api/upload?overwrite=1`.
3. Remote-only new/changed → `GET /api/download`.
4. Both changed → `POST /api/backup?path=remoteKey` then overwrite-upload local bytes to the original name.
5. Optional local deletes: `DELETE /api/delete` (skip unless the client tracks a sync db). Extra remote-only files: download them.
