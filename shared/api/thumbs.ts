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
export const THUMB_CONTENT_TYPES: readonly string[] = ["image/webp", "image/jpeg", "image/png"]

/** Largest accepted X-Thumb-Width / X-Thumb-Height. */
export const THUMB_MAX_DIMENSION = 10_000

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
