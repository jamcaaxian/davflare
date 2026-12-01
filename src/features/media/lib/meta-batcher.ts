import type { PhotoMetaEntry } from "@shared/api/photos"
import { PHOTO_META_MAX_ENTRIES } from "@shared/api/photos"

import { mediaApi } from "./api"

/**
 * Photo-index writes are batched per folder: a burst of thumbnails (scrolling a new folder,
 * uploading 300 photos) becomes a few `POST /api/photos/meta` calls instead of one per photo, which
 * also keeps the per-folder index from bouncing between concurrent writers.
 */
const FLUSH_DELAY_MS = 800
const pending = new Map<string, Record<string, PhotoMetaEntry>>()
let timer: ReturnType<typeof setTimeout> | null = null

export function queuePhotoMeta(
  dir: string,
  name: string,
  entry: PhotoMetaEntry
): void {
  let entries = pending.get(dir)
  if (!entries) pending.set(dir, (entries = {}))
  entries[name] = entry
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => void flushPhotoMeta(), FLUSH_DELAY_MS)
}

export async function flushPhotoMeta(): Promise<void> {
  timer = null
  const batches = [...pending.entries()]
  pending.clear()
  for (const [dir, entries] of batches) {
    const names = Object.keys(entries)
    for (let i = 0; i < names.length; i += PHOTO_META_MAX_ENTRIES) {
      const chunk = Object.fromEntries(
        names
          .slice(i, i + PHOTO_META_MAX_ENTRIES)
          .map((name) => [name, entries[name]!])
      )
      try {
        await mediaApi.postMeta({ dir, entries: chunk })
      } catch {
        // Metadata is an optimisation: the thumbnails exist, the next view re-probes and rewrites it.
      }
    }
  }
}
