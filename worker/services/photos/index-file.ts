/**
 * Per-folder photo metadata index: `_$flaredrive$/photo-index/{sha256(dir)}.json` (PhotoIndexFile).
 * Read for `/api/list?media=1` and `/api/photos`; written by `POST /api/photos/meta`.
 */
import type {
  MediaInfo,
  PhotoIndexFile,
  PhotoMetaEntry,
} from "@shared/api/photos"
import { R2_KEYS } from "@shared/constants"
import { HttpError } from "../../core/http"
import { sha256Hex } from "../../core/security"

/** `dir` is a folder key without trailing slash ("" = root). */
export async function photoIndexKey(dir: string): Promise<string> {
  return `${R2_KEYS.photoIndex}${await sha256Hex(dir.replace(/\/+$/, ""))}.json`
}

function parseIndex(raw: unknown): PhotoIndexFile | null {
  if (!raw || typeof raw !== "object") return null
  const parsed = raw as PhotoIndexFile
  return parsed.entries && typeof parsed.entries === "object" ? parsed : null
}

export async function readPhotoIndex(
  bucket: R2Bucket,
  dir: string
): Promise<PhotoIndexFile | null> {
  const object = await bucket.get(await photoIndexKey(dir))
  if (object === null) return null
  try {
    return parseIndex(await object.json())
  } catch {
    return null
  }
}

/** MediaInfo for `name` when the index entry still matches the object's etag (quotes ignored). */
export function mediaFor(
  index: PhotoIndexFile | null,
  name: string,
  etag: string | null
): MediaInfo | undefined {
  const entry = index?.entries[name]
  if (!entry || !etag) return undefined
  if (entry.etag.replace(/"/g, "") !== etag.replace(/"/g, "")) return undefined
  const media: MediaInfo = { w: entry.w, h: entry.h }
  if (entry.taken) media.taken = entry.taken
  if (entry.durationMs !== undefined) media.durationMs = entry.durationMs
  // Early v2 builds never recorded EXIF; let the client read it once (videos have no EXIF to miss).
  if (
    entry.v === undefined &&
    !entry.taken &&
    !entry.camera &&
    entry.durationMs === undefined
  )
    media.exifStale = true
  return media
}

const MAX_ATTEMPTS = 6

/**
 * Merge `entries` (replacing per name) into the folder's index with an ETag-conditional write,
 * retrying on concurrent updates. Returns the number of entries written.
 */
export async function mergePhotoIndex(
  bucket: R2Bucket,
  dir: string,
  entries: Record<string, PhotoMetaEntry>
): Promise<number> {
  const names = Object.keys(entries)
  if (names.length === 0) return 0
  const key = await photoIndexKey(dir)
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const current = await bucket.get(key)
    let index: PhotoIndexFile | null = null
    if (current) {
      try {
        index = parseIndex(await current.json())
      } catch {
        index = null
      }
    }
    const next: PhotoIndexFile = {
      version: 1,
      dir,
      updatedAt: new Date().toISOString(),
      entries: { ...(index?.entries ?? {}), ...entries },
    }
    const written = await bucket.put(key, JSON.stringify(next), {
      httpMetadata: { contentType: "application/json" },
      onlyIf: current
        ? { etagMatches: current.etag }
        : { etagDoesNotMatch: "*" },
    })
    if (written) return names.length
    // Someone else wrote the index in between: back off a little and merge again.
    await new Promise((resolve) =>
      setTimeout(resolve, 15 * attempt + Math.random() * 25)
    )
  }
  throw new HttpError(409, "conflict", "Photo index is busy, try again")
}
