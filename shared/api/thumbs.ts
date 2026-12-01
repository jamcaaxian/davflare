/**
 * v2 thumbnails. New in v2. Stored at `_$flaredrive$/thumbs/v2/{etag}/{size}.webp` (the stored
 * Content-Type may also be JPEG/PNG: browsers without WebP encoding fall back to JPEG).
 *
 * GET  /api/thumbs/:etag/:size  owner or token(api) → 200 image (`Cache-Control: private,
 *                               max-age=31536000, immutable`, ETag, headers X-Thumb-Width /
 *                               X-Thumb-Height) | 304 | 404 not generated yet. HEAD is supported.
 * PUT  /api/thumbs/:etag/:size  owner or a writable token(api); body image/webp | image/jpeg |
 *                               image/png ≤ THUMB_MAX_BYTES; headers X-Thumb-Width, X-Thumb-Height
 *                               (required, 1–10000) and X-Source-Key (the file the thumbnail was made
 *                               from; required for tokens, checked against the token root and the
 *                               object's current ETag; 409 `stale_source` when it no longer matches)
 *                               → 204
 * POST /api/thumbs/generate     v2. owner or a writable token(api), ThumbGenerateRequest
 *                               → 200 ThumbGenerateResponse. Builds both sizes on the server with the
 *                               Cloudflare Images binding, so the original never travels to the
 *                               browser. 404 missing/outside the token root · 409 `stale_source`
 *                               (etag changed) · 413 `too_large` (> SERVER_THUMB_MAX_BYTES) ·
 *                               415 `unsupported_media` (not a raster photo Images reads: video,
 *                               RAW, SVG, AVIF…) · 422 `thumb_failed` (Images could not decode it) ·
 *                               503 `thumbs_unavailable` (no binding, or the monthly free quota is
 *                               spent). Every error means "generate it in the browser instead".
 *
 * `etag` is the R2 object etag WITHOUT quotes (strip the quotes from ListItem.etag).
 * Invariant kept by the web client: an object has `media` in the photo index ⇔ its v2 thumbnails
 * were generated (both are written by the same job), so `media` lets the UI skip probing.
 * v1 thumbnails (144 px PNG) stay at `/webdav/_$flaredrive$/thumbnails/{digest}.png` (public GET)
 * and serve as blurred placeholders.
 */
import { THUMB_SIZES } from "../constants"

export type ThumbSize = keyof typeof THUMB_SIZES

export const THUMB_SIZE_NAMES: readonly ThumbSize[] = ["grid", "view"]

export const THUMB_WIDTH_HEADER = "X-Thumb-Width"
export const THUMB_HEIGHT_HEADER = "X-Thumb-Height"
export const THUMB_SOURCE_HEADER = "X-Source-Key"

/** Content types a thumbnail may be stored as. */
export const THUMB_CONTENT_TYPES: readonly string[] = [
  "image/webp",
  "image/jpeg",
  "image/png",
]

/** Largest accepted X-Thumb-Width / X-Thumb-Height. */
export const THUMB_MAX_DIMENSION = 10_000

/** Largest original the Images binding accepts (`.input()` limit). */
export const SERVER_THUMB_MAX_BYTES = 20 * 1024 * 1024

export interface ThumbGenerateRequest {
  /** The file to build thumbnails for. */
  key: string
  /** Its etag (unquoted) as the client knows it; a mismatch answers 409 `stale_source`. */
  etag?: string
}

export interface PixelDimensions {
  width: number
  height: number
}

export interface ThumbGenerateResponse {
  etag: string
  /** false when both sizes already existed (nothing was transformed). */
  generated: boolean
  grid: PixelDimensions
  view: PixelDimensions
  /** The original's upright size (EXIF orientation applied), for the photo index. */
  display: PixelDimensions
}

export function isThumbSize(value: string): value is ThumbSize {
  return (THUMB_SIZE_NAMES as readonly string[]).includes(value)
}

/** `"\"abc\""` → `"abc"`; `W/"abc"` → `"abc"`. */
export function unquoteEtag(etag: string): string {
  return etag.replace(/^W\//, "").replace(/^"|"$/g, "")
}

/** R2 etags are an MD5 (32 hex) or `<hex>-<parts>` for multipart objects. */
export function isThumbEtag(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9-]{7,127}$/.test(value)
}
