import type { MediaInfo } from "@shared/api/photos"
import { PHOTO_META_VERSION } from "@shared/api/photos"
import type { PixelDimensions } from "@shared/api/thumbs"
import { basename, parentKey } from "@shared/paths"

import { getApiConfig } from "@/lib/api"
import { fileUrl } from "@/lib/paths"

import { exifToMeta, readExif } from "./exif"
import { queuePhotoMeta } from "./meta-batcher"
import { learnMedia } from "./thumb-store"

/**
 * One-time EXIF backfill for photo-index entries written before EXIF was read correctly
 * (`media.exifStale`). Each photo is re-read once per session, one at a time, through exifr's
 * Range-chunked URL reader (a few KB for most files), and its entry is rewritten with
 * `v: PHOTO_META_VERSION` so it is never flagged again — with or without a capture date.
 */
export interface ExifRefreshSource {
  key: string
  /** Unquoted ETag; the rewritten entry only applies while the file is unchanged. */
  etag: string
  media: MediaInfo
}

/** `etag path`: copies of one file in different folders each need their own index entry. */
const seen = new Set<string>()
const waiting: ExifRefreshSource[] = []
let running = false

export function refreshStaleExif(source: ExifRefreshSource): void {
  const id = `${source.etag} ${source.key}`
  if (!source.media.exifStale || seen.has(id)) return
  // Embed mode authenticates with a header the URL reader cannot send.
  if (getApiConfig().mode !== "web") return
  seen.add(id)
  waiting.push(source)
  void pump()
}

/**
 * Thumbnails the server just built: record the photo's size at once, then its EXIF (capture date,
 * camera) through the same one-at-a-time Range reader. Embed mode cannot authenticate that reader,
 * so its entry is written without `v` — the web app reads the EXIF later.
 */
export function recordServerThumbnail(source: {
  key: string
  etag: string
  display: PixelDimensions
}): void {
  const media = { w: source.display.width, h: source.display.height }
  learnMedia(source.etag, media)
  if (getApiConfig().mode !== "web") {
    queuePhotoMeta(parentKey(source.key), basename(source.key), {
      etag: source.etag,
      ...media,
    })
    return
  }
  refreshStaleExif({
    key: source.key,
    etag: source.etag,
    media: { ...media, exifStale: true },
  })
}

async function pump(): Promise<void> {
  if (running) return
  running = true
  try {
    for (let next = waiting.shift(); next; next = waiting.shift())
      await refresh(next)
  } finally {
    running = false
  }
}

async function refresh({ key, etag, media }: ExifRefreshSource): Promise<void> {
  const exif = await readExif(fileUrl(key))
  const facts = exifToMeta(exif)
  queuePhotoMeta(parentKey(key), basename(key), {
    etag,
    w: media.w,
    h: media.h,
    ...facts,
    v: PHOTO_META_VERSION,
  })
  learnMedia(etag, {
    w: media.w,
    h: media.h,
    ...(facts.taken ? { taken: facts.taken } : {}),
  })
}

/** Test helper. */
export function resetExifRefresh(): void {
  seen.clear()
  waiting.length = 0
}
