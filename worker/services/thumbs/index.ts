/**
 * v2 thumbnails: `_$flaredrive$/thumbs/v2/{etag}/{size}.webp`, addressed by the source object's
 * ETag so a thumbnail survives renames/moves (same bytes ⇒ same etag) and is shared by duplicates.
 * The web client generates them (it has the pixels) and PUTs them here; the Worker only stores and
 * serves them. customMetadata: `w`, `h` (pixel size of the thumbnail) and `src` (the key it was
 * made from, used by maintenance).
 */
import { unquoteEtag, type ThumbSize } from "@shared/api/thumbs"
import { INTERNAL_PREFIX, R2_KEYS } from "@shared/constants"
import { isInternalKey } from "@shared/paths"
import type { Env } from "../../env"
import { registerMaintenance } from "../../scheduled"

export { generateServerThumbs, serverThumbnailable } from "./generate"

export interface ThumbMeta {
  w: number
  h: number
  /** Key of the object the thumbnail was generated from. */
  src?: string
  /** v2, server-generated view only: the original's upright size. */
  ow?: number
  oh?: number
}

export function thumbKey(etag: string, size: ThumbSize): string {
  return `${R2_KEYS.thumbsV2}${etag}/${size}.webp`
}

export function readThumb(
  bucket: R2Bucket,
  etag: string,
  size: ThumbSize,
  onlyIf?: R2Conditional | Headers
): Promise<R2ObjectBody | R2Object | null> {
  return bucket.get(thumbKey(etag, size), onlyIf ? { onlyIf } : undefined)
}

export function writeThumb(
  bucket: R2Bucket,
  etag: string,
  size: ThumbSize,
  body: ArrayBuffer | ArrayBufferView,
  contentType: string,
  meta: ThumbMeta
): Promise<R2Object> {
  const customMetadata: Record<string, string> = {
    w: String(meta.w),
    h: String(meta.h),
  }
  if (meta.src) customMetadata.src = meta.src
  if (meta.ow && meta.oh) {
    customMetadata.ow = String(meta.ow)
    customMetadata.oh = String(meta.oh)
  }
  return bucket.put(thumbKey(etag, size), body, {
    httpMetadata: {
      contentType,
      cacheControl: "private, max-age=31536000, immutable",
    },
    customMetadata,
  })
}

/* —— Maintenance: drop thumbnails whose source was replaced by different content ——————————— */

/**
 * Bounded sweep over the v2 thumbnail tree. A thumbnail is deleted only when its recorded `src`
 * still exists with a DIFFERENT etag (the file was overwritten, so the old pixels are stale).
 * Thumbnails whose source is gone are kept: the file may have been moved (same etag, still valid
 * for the new path) and a leaked thumbnail costs far less than regenerating one from the original.
 */
const GC_STATE_KEY = `${INTERNAL_PREFIX}stats/thumbs-gc.json`
const GC_PAGE = 500
const GC_HEAD_BUDGET = 200

interface GcState {
  cursor?: string
}

async function readGcState(bucket: R2Bucket): Promise<GcState> {
  const object = await bucket.get(GC_STATE_KEY)
  if (!object) return {}
  try {
    return (await object.json()) as GcState
  } catch {
    return {}
  }
}

export async function sweepReplacedThumbs(
  bucket: R2Bucket,
  options: { page?: number; headBudget?: number } = {}
): Promise<{ scanned: number; deleted: number; done: boolean }> {
  const state = await readGcState(bucket)
  const listing = await bucket.list({
    prefix: R2_KEYS.thumbsV2,
    cursor: state.cursor,
    limit: options.page ?? GC_PAGE,
    include: ["customMetadata"],
  })

  // etag → { src, keys }
  const groups = new Map<string, { src?: string; keys: string[] }>()
  for (const object of listing.objects) {
    const rest = object.key.slice(R2_KEYS.thumbsV2.length)
    const slash = rest.indexOf("/")
    if (slash <= 0) continue
    const etag = rest.slice(0, slash)
    const group = groups.get(etag) ?? { keys: [] }
    group.keys.push(object.key)
    const src = object.customMetadata?.src
    if (src && !group.src) group.src = src
    groups.set(etag, group)
  }

  let budget = options.headBudget ?? GC_HEAD_BUDGET
  const stale: string[] = []
  for (const [etag, group] of groups) {
    if (!group.src || isInternalKey(group.src)) continue
    if (budget-- <= 0) break
    const head = await bucket.head(group.src)
    if (head && unquoteEtag(head.httpEtag) !== etag) stale.push(...group.keys)
  }
  if (stale.length > 0) await bucket.delete(stale)

  const done = !listing.truncated
  await bucket.put(
    GC_STATE_KEY,
    JSON.stringify(done ? {} : ({ cursor: listing.cursor } satisfies GcState)),
    {
      httpMetadata: { contentType: "application/json" },
    }
  )
  return { scanned: listing.objects.length, deleted: stale.length, done }
}

registerMaintenance({
  name: "thumbs-v2-replaced",
  run: (env: Env) => sweepReplacedThumbs(env.BUCKET),
})
