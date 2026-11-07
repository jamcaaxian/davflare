/**
 * Slice: shares/collect/images. Implements `/api/shares` (GET/POST/DELETE, owner or token "api")
 * and the public landing at `/share/{token}` (`?download=1`, `?raw=1`, `?code=`, form POST that
 * sets the `fd_share_code` cookie, Range, CSP sandbox on raw bytes, 410 expired / 404 revoked / 403 code).
 * Contract: legacy/functions/api/shares.ts + share/[[token]].ts, docs/API.md; add shared/api/shares.ts.
 * Rate-limit extract-code attempts with PUBLIC_LIMITER.
 */
import { placeholderRouter } from "./placeholder"

export const sharesApiRoutes = placeholderRouter("/api/shares")
/** Mounted at `/share` WITHOUT the authenticate middleware (public). */
export const sharePublicRoutes = placeholderRouter("/share")
