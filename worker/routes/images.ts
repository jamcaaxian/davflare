/**
 * Slice: shares/collect/images. Implements `/api/images` (GET list, POST raw body + X-File-Name or
 * multipart `file`, DELETE ?id=) gated by the `imageHost` flag. Public bytes are served on SITES_HOST
 * at `/i/{id}` by worker/routes/sites.ts `handleSitesHostRequest` (image branch lives with this slice:
 * export a `serveImage(env, id, head)` from worker/services/images and call it there).
 * Contract: legacy/functions/api/images.ts + _images.ts, docs/API.md; add shared/api/images.ts.
 */
import { placeholderRouter } from "./placeholder"

export const imagesRoutes = placeholderRouter("/api/images")
