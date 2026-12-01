/**
 * Walk user keys under a prefix and keep photos/videos (`GET /api/photos`).
 *
 * R2 lists keys in byte order, so the internal tree (`_$flaredrive$/…`, possibly tens of thousands
 * of thumbnails and trash copies) and `sites/` are contiguous ranges. Instead of paging through
 * them, a page stops at the first such key and the next page resumes *after* the whole range
 * (`startAfter`). The public cursor is opaque: `c:<r2 cursor>` or `a:<startAfter key>`.
 */
import { mediaKindOf, type PhotoItem } from "@shared/api/photos"
import { INTERNAL_PREFIX, META, SITES_PREFIX } from "@shared/constants"
import { basename, parentKey } from "@shared/paths"
import { mapLimit } from "../../core/concurrency"
import { badRequest } from "../../core/http"
import {
  isDirectoryMarker,
  isValidThumbnailDigest,
  logicalMtime,
} from "../../core/storage"
import { mediaFor, readPhotoIndex } from "./index-file"

/** Sorts after every ASCII key below a prefix: skips the whole range in one `startAfter`. */
const RANGE_END = "￿"

/** Ranges skipped when walking from the drive root. */
const ROOT_SKIPPED = [INTERNAL_PREFIX, SITES_PREFIX]

function decodeCursor(cursor: string | null | undefined): {
  cursor?: string
  startAfter?: string
} {
  if (!cursor) return {}
  if (cursor.startsWith("c:")) return { cursor: cursor.slice(2) }
  if (cursor.startsWith("a:")) return { startAfter: cursor.slice(2) }
  throw badRequest("Invalid cursor", "invalid_cursor")
}

function iso(date: Date): string {
  return Number.isNaN(date.getTime())
    ? new Date(0).toISOString()
    : date.toISOString()
}

export interface ScanResult {
  items: PhotoItem[]
  nextCursor?: string
}

/**
 * One page: scans at most `limit` objects under `prefix` ("" or "a/b/") and returns the media among
 * them, merged with the per-folder photo index.
 */
export async function scanMedia(
  bucket: R2Bucket,
  prefix: string,
  options: { cursor?: string | null; limit: number }
): Promise<ScanResult> {
  const position = decodeCursor(options.cursor)
  const listing = await bucket.list({
    prefix,
    limit: options.limit,
    include: ["httpMetadata", "customMetadata"],
    ...position,
  })

  const found: R2Object[] = []
  let nextCursor: string | undefined = listing.truncated
    ? `c:${listing.cursor}`
    : undefined
  for (const object of listing.objects) {
    const skipped =
      prefix === ""
        ? ROOT_SKIPPED.find((range) => object.key.startsWith(range))
        : undefined
    if (skipped) {
      // Everything after this key in the page belongs to the range (byte order) or comes after
      // it; resume past the range on the next request instead of paging through it.
      nextCursor = `a:${skipped}${RANGE_END}`
      break
    }
    if (isDirectoryMarker(object)) continue
    if (!mediaKindOf(object.key, object.httpMetadata?.contentType)) continue
    found.push(object)
  }

  // One index read per folder present in the page.
  const dirs = [...new Set(found.map((object) => parentKey(object.key)))]
  const indexes = new Map(
    await mapLimit(
      dirs,
      6,
      async (dir) => [dir, await readPhotoIndex(bucket, dir)] as const
    )
  )

  const items = found.map((object) => {
    const item: PhotoItem = {
      key: object.key,
      size: object.size,
      uploaded: iso(object.uploaded),
      etag: object.httpEtag,
      contentType:
        object.httpMetadata?.contentType || "application/octet-stream",
    }
    if (object.customMetadata?.[META.mtime])
      item.mtime = iso(logicalMtime(object))
    const digest = object.customMetadata?.[META.thumbnail]
    if (isValidThumbnailDigest(digest)) item.thumbnail = digest
    const media = mediaFor(
      indexes.get(parentKey(object.key)) ?? null,
      basename(object.key),
      object.httpEtag
    )
    if (media) item.media = media
    return item
  })

  return nextCursor ? { items, nextCursor } : { items }
}
