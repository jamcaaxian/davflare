/**
 * v2 thumbnails. New in v2. Stored at `_$flaredrive$/thumbs/v2/{etag}/{size}.webp`.
 *
 * GET /api/thumbs/:etag/:size   owner/token(api) → 200 image (`Cache-Control: private,
 *                               max-age=31536000, immutable`, headers X-Thumb-Width/X-Thumb-Height)
 *                               | 404 not generated yet
 * PUT /api/thumbs/:etag/:size   owner only; body image/webp or image/jpeg ≤ THUMB_MAX_BYTES;
 *                               headers X-Thumb-Width, X-Thumb-Height (required), X-Source-Key
 *                               (optional, for maintenance) → 204
 *
 * `etag` is the R2 object etag WITHOUT quotes (strip the quotes from ListItem.etag).
 * v1 thumbnails (144 px PNG) stay at `/webdav/_$flaredrive$/thumbnails/{digest}.png` (public GET)
 * and serve as blurred placeholders.
 */
import { THUMB_SIZES } from "../constants"

export type ThumbSize = keyof typeof THUMB_SIZES

export const THUMB_SIZE_NAMES: readonly ThumbSize[] = ["grid", "view"]

export const THUMB_WIDTH_HEADER = "X-Thumb-Width"
export const THUMB_HEIGHT_HEADER = "X-Thumb-Height"
export const THUMB_SOURCE_HEADER = "X-Source-Key"

/** `"\"abc\""` → `"abc"`; `W/"abc"` → `"abc"`. */
export function unquoteEtag(etag: string): string {
  return etag.replace(/^W\//, "").replace(/^"|"$/g, "")
}
