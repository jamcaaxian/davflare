/**
 * Daily cleanup for file request links (registered with the cron in worker/routes/collect.ts):
 * - release pending slots of abandoned uploads and abort their multipart uploads;
 * - delete staged objects left behind by an interrupted complete (staging is never needed once
 *   the file was placed, and a complete takes seconds, so anything older than a day is garbage).
 * Records themselves are kept (expired and disabled links stay visible to the owner).
 */
import { R2_KEYS } from "@shared/constants"
import { chunk } from "../../core/concurrency"
import {
  COLLECT_PENDING_TTL_MS,
  abortCollectUpload,
  isCollectToken,
  mutateCollect,
  prunePending,
} from "./index"

export async function runCollectMaintenance(
  bucket: R2Bucket,
  now = Date.now()
): Promise<void> {
  let cursor: string | undefined
  do {
    const listing = await bucket.list({ prefix: R2_KEYS.collects, cursor })
    for (const object of listing.objects) {
      const token = object.key
        .slice(R2_KEYS.collects.length)
        .replace(/\.json$/, "")
      if (!object.key.endsWith(".json") || !isCollectToken(token)) continue
      let stale: Array<[string, string]> = []
      const result = await mutateCollect(bucket, token, (record) => {
        stale = prunePending(record, now)
        return { write: stale.length > 0, result: null }
      })
      if (result.ok)
        for (const [uploadId, staging] of stale)
          await abortCollectUpload(bucket, staging, uploadId)
    }
    cursor = listing.truncated ? listing.cursor : undefined
  } while (cursor)

  const leftovers: string[] = []
  cursor = undefined
  do {
    const listing = await bucket.list({
      prefix: R2_KEYS.collectStaging,
      cursor,
    })
    for (const object of listing.objects) {
      if (now - object.uploaded.getTime() > COLLECT_PENDING_TTL_MS)
        leftovers.push(object.key)
    }
    cursor = listing.truncated ? listing.cursor : undefined
  } while (cursor)
  for (const batch of chunk(leftovers, 1000)) await bucket.delete(batch)
}
