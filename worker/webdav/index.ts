/**
 * Slice: webdav. Mounted at `/webdav` (all methods incl. PROPFIND/PROPPATCH/MKCOL/COPY/MOVE/LOCK/UNLOCK).
 * Port legacy/functions/webdav/** exactly (compat list in docs/architecture.md §3.7) on top of
 * worker/core/storage.ts, plus the listed fixes. Auth: owner (session or Basic), token with scope
 * "webdav" (Basic password = token; honour readOnly/root), WEBDAV_PUBLIC_READ for read methods.
 * Answer 401 with `WWW-Authenticate: Basic realm="Davflare"` for WebDAV clients. The `webdav` flag
 * gate already ran (worker/middleware.ts gateWebdav). v1 thumbnails under
 * `/webdav/_$flaredrive$/thumbnails/` stay publicly readable.
 */
import { placeholderRouter } from "../routes/placeholder"

export const webdavRoutes = placeholderRouter("/webdav")
