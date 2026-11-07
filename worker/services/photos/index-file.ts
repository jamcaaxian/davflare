/**
 * Per-folder photo metadata index: `_$flaredrive$/photo-index/{sha256(dir)}.json` (PhotoIndexFile).
 * Read here (for `/api/list?media=1`); the media slice owns writes (`POST /api/photos/meta`).
 */
import type { MediaInfo, PhotoIndexFile } from "@shared/api/photos"
import { R2_KEYS } from "@shared/constants"
import { sha256Hex } from "../../core/security"

/** `dir` is a folder key without trailing slash ("" = root). */
export async function photoIndexKey(dir: string): Promise<string> {
  return `${R2_KEYS.photoIndex}${await sha256Hex(dir.replace(/\/+$/, ""))}.json`
}

export async function readPhotoIndex(bucket: R2Bucket, dir: string): Promise<PhotoIndexFile | null> {
  const object = await bucket.get(await photoIndexKey(dir))
  if (object === null) return null
  try {
    const parsed = (await object.json()) as PhotoIndexFile
    return parsed && typeof parsed === "object" && parsed.entries ? parsed : null
  } catch {
    return null
  }
}

/** MediaInfo for `name` when the index entry still matches the object's etag (quotes ignored). */
export function mediaFor(index: PhotoIndexFile | null, name: string, etag: string | null): MediaInfo | undefined {
  const entry = index?.entries[name]
  if (!entry || !etag) return undefined
  if (entry.etag.replace(/"/g, "") !== etag.replace(/"/g, "")) return undefined
  const media: MediaInfo = { w: entry.w, h: entry.h }
  if (entry.taken) media.taken = entry.taken
  if (entry.durationMs !== undefined) media.durationMs = entry.durationMs
  return media
}
