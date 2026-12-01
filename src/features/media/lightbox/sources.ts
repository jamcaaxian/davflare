import type { ListItem } from "@shared/api"
import { unquoteEtag } from "@shared/api/thumbs"
import { THUMB_SIZES } from "@shared/constants"
import { extension } from "@shared/paths"

import { fileUrl, thumbUrl } from "@/lib/paths"

import { browserDecodesHeic, isHeic, isThumbnailable } from "../lib/kinds"
import { getThumb } from "../lib/thumb-store"
import type { Size } from "./zoom-math"

/**
 * Which pixels the lightbox shows for an image, from cheapest to sharpest:
 *   grid thumbnail (already on screen in the grid: instant placeholder)
 *   → view thumbnail (`/api/thumbs/{etag}/view`, 1920 px; on 404 the original instead)
 *   → original (`/webdav/…`, native `<img>` with the session cookie) once zooming needs it.
 * Animated and small files go straight to the original: the view thumbnail is a still WebP.
 */
export interface ImageSources {
  /** Instant placeholder (null when the file has no thumbnail yet). */
  grid: string | null
  /** 1920 px rendition; null when the original is preferred outright. */
  view: string | null
  /** The original's URL; HEIC outside Safari must be converted first (`convert`). */
  original: string
  /** The original is HEIC and this browser cannot decode it: fetch + convert (heic-to). */
  convert: boolean
}

/** Below this size the original loads about as fast as the view rendition and is pixel-exact. */
export const SMALL_ORIGINAL_BYTES = 1.5 * 1024 * 1024

const ANIMATED = new Set(["gif", "apng"])
const VECTOR = new Set(["svg"])

export function imageSources(item: ListItem): ImageSources {
  const etag = item.etag ? unquoteEtag(item.etag) : null
  const thumbnailable = etag !== null && isThumbnailable(item)
  const ext = extension(item.name)
  const convert = isHeic(item) && !browserDecodesHeic()
  const direct =
    ANIMATED.has(ext) ||
    VECTOR.has(ext) ||
    !thumbnailable ||
    (!convert && item.size > 0 && item.size <= SMALL_ORIGINAL_BYTES)
  const local = etag ? getThumb(etag).localUrl : undefined
  return {
    grid: thumbnailable && etag ? (local ?? thumbUrl(etag, "grid")) : null,
    view: direct || !etag ? null : thumbUrl(etag, "view"),
    original: fileUrl(item.key),
    convert,
  }
}

/** Natural size of the view rendition for an image of `natural` size (never upscaled). */
export function viewRenditionSize(natural: Size | null): Size | null {
  if (!natural) return null
  const scale = Math.min(
    1,
    THUMB_SIZES.view / Math.max(natural.width, natural.height)
  )
  return {
    width: Math.round(natural.width * scale),
    height: Math.round(natural.height * scale),
  }
}

/**
 * Whether the original is needed for the displayed size: the view rendition would be stretched
 * by more than `tolerance` on this screen. Without a known rendition size, any zoom asks for it.
 */
export function needsOriginal(options: {
  fit: Size
  scale: number
  dpr: number
  /** Natural size of what is shown now (the view rendition). */
  shown: Size | null
  tolerance?: number
}): boolean {
  const { fit, scale, dpr, shown, tolerance = 1.5 } = options
  if (!shown) return scale > 1.01
  const devicePixels = Math.max(fit.width, fit.height) * scale * dpr
  return devicePixels > Math.max(shown.width, shown.height) * tolerance
}
