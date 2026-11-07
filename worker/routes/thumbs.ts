/**
 * Slice: media/thumbs. Implements `GET/PUT /api/thumbs/:etag/:size` (v2 thumbnails at
 * `_$flaredrive$/thumbs/v2/{etag}/{size}.webp`, `customMetadata { w, h }`, immutable private cache)
 * and a maintenance task collecting orphans. Contract: shared/api/thumbs.ts, architecture §3.5/§4.6.
 * Auth: GET owner or token "api"; PUT owner only.
 */
import { placeholderRouter } from "./placeholder"

export const thumbsRoutes = placeholderRouter("/api/thumbs")
