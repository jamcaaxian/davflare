import type { PhotoMetaEntry } from "@shared/api/photos"
import { mediaKindOf, PHOTO_META_VERSION } from "@shared/api/photos"
import { basename, parentKey } from "@shared/paths"

import { getApiConfig } from "@/lib/api"
import { fileUrl } from "@/lib/paths"

import { mediaApi } from "./api"
import { exifToMeta, readExif } from "./exif"
import { fileLink } from "./file-links"
import { heicToJpeg } from "./heic"
import { blobImageSize, orientedSize, type PixelSize } from "./image-size"
import { browserDecodesHeic, isHeic, isRaw } from "./kinds"
import { queuePhotoMeta } from "./meta-batcher"
import { renderThumbs, type RenderedThumbs } from "./render"
import { learnMedia } from "./thumb-store"
import type { RenderRequest, RenderResponse } from "./thumb.worker"
import { captureVideoFrame } from "./video-poster"

/** A file to build thumbnails for. `file` is set when the bytes are already local (uploads). */
export interface ThumbSource {
  key: string
  /** Unquoted ETag of the stored object. */
  etag: string
  contentType?: string
  size: number
  file?: Blob
}

export interface GeneratedThumbs extends RenderedThumbs {
  entry: PhotoMetaEntry
}

/** The file can never be thumbnailed by this browser (not worth retrying). */
export class UnsupportedMediaError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "UnsupportedMediaError"
  }
}

/** Larger originals are not downloaded just to make a thumbnail. */
export const MAX_REMOTE_IMAGE_BYTES = 80 * 1024 * 1024
/** Without signed links, embedded videos are downloaded whole for a poster frame: skip huge ones. */
const MAX_REMOTE_VIDEO_BYTES = 150 * 1024 * 1024

/* —— Worker client ————————————————————————————————————————————————————————————— */

let worker: Worker | null | undefined
let nextId = 1
const inflight = new Map<
  number,
  { resolve: (value: RenderedThumbs) => void; reject: (error: Error) => void }
>()

function getWorker(): Worker | null {
  if (worker !== undefined) return worker
  try {
    worker =
      typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined"
        ? new Worker(new URL("./thumb.worker.ts", import.meta.url), {
            type: "module",
            name: "thumbnails",
          })
        : null
  } catch {
    worker = null
  }
  worker?.addEventListener("message", (event: MessageEvent<RenderResponse>) => {
    const response = event.data
    const pending = inflight.get(response.id)
    if (!pending) return
    inflight.delete(response.id)
    if (response.ok) pending.resolve(response.result)
    else
      pending.reject(
        response.undecodable
          ? new UnsupportedMediaError(response.error)
          : new Error(response.error)
      )
  })
  worker?.addEventListener("error", () => {
    // A crashed worker (e.g. out of memory) fails its jobs; the next job starts a fresh one.
    for (const pending of inflight.values())
      pending.reject(new Error("thumbnail worker crashed"))
    inflight.clear()
    worker?.terminate()
    worker = undefined
  })
  return worker
}

async function render(
  blob: Blob,
  size: PixelSize | null
): Promise<RenderedThumbs> {
  const target = getWorker()
  if (!target) {
    try {
      return await renderThumbs(blob, size)
    } catch (error) {
      const name = (error as Error)?.name
      if (name === "InvalidStateError" || name === "EncodingError")
        throw new UnsupportedMediaError(String(error))
      throw error
    }
  }
  const id = nextId++
  return new Promise((resolve, reject) => {
    inflight.set(id, { resolve, reject })
    target.postMessage({ id, blob, size } satisfies RenderRequest)
  })
}

/* —— Generation ——————————————————————————————————————————————————————————————— */

async function generateImage(
  source: ThumbSource,
  signal?: AbortSignal
): Promise<GeneratedThumbs> {
  if (isRaw({ name: source.key })) throw new UnsupportedMediaError("camera RAW")
  let blob = source.file
  if (!blob) {
    if (source.size > MAX_REMOTE_IMAGE_BYTES)
      throw new UnsupportedMediaError("too large to download")
    blob = await (await mediaApi.original(source.key, signal)).blob()
  }
  signal?.throwIfAborted()

  const exif = await readExif(blob)
  const converted =
    isHeic({ name: source.key, contentType: source.contentType }) &&
    !browserDecodesHeic()
  // libheif applies the HEIC rotation itself, so the converted JPEG is already upright.
  const decodable = converted ? await heicToJpeg(blob) : blob
  const orientation = converted ? 1 : (exif?.Orientation ?? 1)
  const header = await blobImageSize(decodable)
  const size = header ? orientedSize(header, orientation) : null
  // Rotated orientations decode at full size first (see renderThumbs).
  const rendered = await render(decodable, orientation >= 5 ? null : size)

  const display = size ?? {
    width: rendered.view.width,
    height: rendered.view.height,
  }
  return {
    ...rendered,
    entry: {
      etag: source.etag,
      w: display.width,
      h: display.height,
      ...exifToMeta(exif),
      v: PHOTO_META_VERSION,
    },
  }
}

async function generateVideo(
  source: ThumbSource,
  signal?: AbortSignal
): Promise<GeneratedThumbs> {
  let file = source.file
  let remote = fileUrl(source.key)
  let crossOrigin: "use-credentials" | "anonymous" = "use-credentials"
  if (!file && getApiConfig().mode === "embed") {
    // Embedded in the extension a bare <video src> cannot send Authorization: a signed link lets it
    // fetch only the bytes around the frame. Instances without links get the bytes fetched whole.
    const link = await fileLink(source.key, signal).catch((error: unknown) => {
      if (signal?.aborted) throw error
      return null
    })
    if (link) {
      remote = link
      crossOrigin = "anonymous"
    } else {
      if (source.size > MAX_REMOTE_VIDEO_BYTES)
        throw new UnsupportedMediaError("too large to download")
      file = await (await mediaApi.original(source.key, signal)).blob()
    }
  }
  const local = file ? URL.createObjectURL(file) : null
  try {
    const frame = await captureVideoFrame(
      local ?? remote,
      signal,
      local ? "use-credentials" : crossOrigin
    )
    const rendered = await render(frame.blob, {
      width: frame.width,
      height: frame.height,
    })
    const entry: PhotoMetaEntry = {
      etag: source.etag,
      w: frame.width,
      h: frame.height,
    }
    if (frame.durationMs !== undefined) entry.durationMs = frame.durationMs
    return { ...rendered, entry }
  } finally {
    if (local) URL.revokeObjectURL(local)
  }
}

export function generateThumbnails(
  source: ThumbSource,
  signal?: AbortSignal
): Promise<GeneratedThumbs> {
  const kind = mediaKindOf(source.key, source.contentType)
  if (kind === "video") return generateVideo(source, signal)
  if (kind === "image") return generateImage(source, signal)
  return Promise.reject(new UnsupportedMediaError("not a photo or video"))
}

/**
 * Upload both sizes, then the index entry. Writing the entry last keeps the invariant the UI relies
 * on: an item with `media` has its v2 thumbnails.
 */
export async function storeThumbnails(
  source: ThumbSource,
  generated: GeneratedThumbs,
  signal?: AbortSignal
) {
  await mediaApi.putThumb(
    source.etag,
    "grid",
    generated.grid.blob,
    { ...generated.grid, source: source.key },
    signal
  )
  await mediaApi.putThumb(
    source.etag,
    "view",
    generated.view.blob,
    { ...generated.view, source: source.key },
    signal
  )
  queuePhotoMeta(parentKey(source.key), basename(source.key), generated.entry)
  const { w, h, taken, durationMs } = generated.entry
  learnMedia(source.etag, {
    w,
    h,
    ...(taken ? { taken } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
  })
}
