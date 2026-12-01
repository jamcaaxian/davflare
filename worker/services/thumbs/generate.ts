/**
 * Server-side thumbnails through the Cloudflare Images binding. The original never has to travel to
 * the browser — on a slow or lossy link (mainland China → a far Cloudflare colo) downloading a
 * 10 MB photo just to shrink it was the slowest part of opening a folder for the first time.
 *
 * Output matches the client pipeline (src/features/media/lib/render.ts): EXIF orientation applied,
 * longest edge ≤ 1920 (`view`) and ≤ 480 (`grid`, made from the view), WebP. Each generation costs
 * two unique transformations (Images Free: 5,000 a month; past that Images answers 9422 and the
 * client falls back to generating in the browser — nothing is billed).
 */
import {
  SERVER_THUMB_MAX_BYTES,
  unquoteEtag,
  type PixelDimensions,
  type ThumbGenerateResponse,
  type ThumbSize,
} from "@shared/api/thumbs"
import { THUMB_SIZES } from "@shared/constants"
import { extension, isInternalKey } from "@shared/paths"
import { HttpError, notFound } from "../../core/http"
import { isDirectoryMarker } from "../../core/storage"
import type { Env } from "../../env"
import { thumbKey, writeThumb } from "./index"

/** Raster formats the Images binding decodes on every plan (AVIF input is Enterprise-only). */
const EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "jpe",
  "jfif",
  "png",
  "gif",
  "webp",
  "heic",
  "heif",
  "tif",
  "tiff",
])
const CONTENT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/heic",
  "image/heif",
  "image/tiff",
])
/** Images error code for "monthly transformation quota exceeded" (Images Free). */
const QUOTA_EXCEEDED = 9422

const OUTPUT = { view: { quality: 82 }, grid: { quality: 80 } } as const

export function serverThumbnailable(
  key: string,
  contentType?: string | null
): boolean {
  const ext = extension(key)
  if (ext) return EXTENSIONS.has(ext)
  return CONTENT_TYPES.has(
    (contentType ?? "").split(";")[0]!.trim().toLowerCase()
  )
}

function bytesStream(bytes: ArrayBuffer): ReadableStream<Uint8Array> {
  return new Response(bytes).body!
}

function imagesErrorCode(error: unknown): number | null {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === "number" ? code : null
}

async function dimensionsOf(
  images: ImagesBinding,
  bytes: ArrayBuffer
): Promise<PixelDimensions | null> {
  try {
    const info = await images.info(bytesStream(bytes))
    return "width" in info && info.width > 0 && info.height > 0
      ? { width: info.width, height: info.height }
      : null
  } catch {
    return null
  }
}

async function transform(
  images: ImagesBinding,
  source: ArrayBuffer,
  maxEdge: number,
  quality: number
): Promise<{ bytes: ArrayBuffer; contentType: string }> {
  const result = await images
    .input(bytesStream(source))
    .transform({ width: maxEdge, height: maxEdge, fit: "scale-down" })
    .output({ format: "image/webp", quality, anim: false })
  return {
    bytes: await new Response(result.image()).arrayBuffer(),
    contentType: result.contentType(),
  }
}

/** The original's upright size: its stored size, turned to match the (already upright) rendition. */
function uprightSize(
  original: PixelDimensions | null,
  view: PixelDimensions
): PixelDimensions {
  if (!original) return view
  const sameOrientation =
    original.width >= original.height === view.width >= view.height
  return sameOrientation
    ? original
    : { width: original.height, height: original.width }
}

async function existingThumbs(
  bucket: R2Bucket,
  etag: string
): Promise<Record<ThumbSize, R2Object> | null> {
  const [grid, view] = await Promise.all([
    bucket.head(thumbKey(etag, "grid")),
    bucket.head(thumbKey(etag, "view")),
  ])
  return grid && view ? { grid, view } : null
}

function storedSize(object: R2Object): PixelDimensions {
  return {
    width: Number(object.customMetadata?.w) || 1,
    height: Number(object.customMetadata?.h) || 1,
  }
}

export async function generateServerThumbs(
  env: Pick<Env, "BUCKET" | "IMAGES">,
  key: string,
  expectedEtag?: string
): Promise<ThumbGenerateResponse> {
  if (isInternalKey(key)) throw notFound()
  const head = await env.BUCKET.head(key)
  if (!head || isDirectoryMarker(head)) throw notFound()
  const etag = unquoteEtag(head.httpEtag)
  if (expectedEtag && unquoteEtag(expectedEtag) !== etag) {
    throw new HttpError(
      409,
      "stale_source",
      "The source file changed; regenerate the thumbnail"
    )
  }

  const existing = await existingThumbs(env.BUCKET, etag)
  if (existing) {
    const view = storedSize(existing.view)
    const ow = Number(existing.view.customMetadata?.ow)
    const oh = Number(existing.view.customMetadata?.oh)
    const display = ow > 0 && oh > 0 ? { width: ow, height: oh } : view
    return {
      etag,
      generated: false,
      grid: storedSize(existing.grid),
      view,
      display,
    }
  }

  if (!serverThumbnailable(key, head.httpMetadata?.contentType)) {
    throw new HttpError(
      415,
      "unsupported_media",
      "This file type is thumbnailed in the browser"
    )
  }
  if (head.size > SERVER_THUMB_MAX_BYTES)
    throw new HttpError(413, "too_large", "Too large for server thumbnails")
  const images = env.IMAGES
  if (!images)
    throw new HttpError(
      503,
      "thumbs_unavailable",
      "Server thumbnails are not configured"
    )

  const object = await env.BUCKET.get(key, { onlyIf: { etagMatches: etag } })
  if (!object || !("body" in object)) {
    throw new HttpError(
      409,
      "stale_source",
      "The source file changed; regenerate the thumbnail"
    )
  }
  const original = await object.arrayBuffer()

  try {
    const [originalSize, view] = await Promise.all([
      dimensionsOf(images, original),
      transform(images, original, THUMB_SIZES.view, OUTPUT.view.quality),
    ])
    const viewSize = await dimensionsOf(images, view.bytes)
    if (!viewSize)
      throw new HttpError(
        422,
        "thumb_failed",
        "Images returned an unreadable rendition"
      )
    const grid = await transform(
      images,
      view.bytes,
      THUMB_SIZES.grid,
      OUTPUT.grid.quality
    )
    const gridSize = (await dimensionsOf(images, grid.bytes)) ?? viewSize
    const display = uprightSize(originalSize, viewSize)

    // The view first: a grid without a view would make the lightbox fall back to the original.
    await writeThumb(env.BUCKET, etag, "view", view.bytes, view.contentType, {
      w: viewSize.width,
      h: viewSize.height,
      src: key,
      ow: display.width,
      oh: display.height,
    })
    await writeThumb(env.BUCKET, etag, "grid", grid.bytes, grid.contentType, {
      w: gridSize.width,
      h: gridSize.height,
      src: key,
    })
    return { etag, generated: true, grid: gridSize, view: viewSize, display }
  } catch (error) {
    if (error instanceof HttpError) throw error
    const code = imagesErrorCode(error)
    if (code === QUOTA_EXCEEDED) {
      throw new HttpError(
        503,
        "thumbs_unavailable",
        "The monthly Images quota is used up"
      )
    }
    throw new HttpError(
      422,
      "thumb_failed",
      `Images could not read this file${code ? ` (${code})` : ""}`
    )
  }
}
