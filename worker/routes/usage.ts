/**
 * Storage usage (shared/api/usage.ts). Owner only. Walks the whole bucket at most hourly and caches
 * the result at `_$flaredrive$/stats/usage.json`; `?refresh=1` recomputes.
 */
import type { UsageResponse } from "@shared/api/usage"
import { R2_KEYS } from "@shared/constants"
import { isInternalKey } from "@shared/paths"
import { requireOwner } from "../core/auth"
import { json } from "../core/http"
import { isDirectoryMarker } from "../core/storage"
import { isTruthyParam } from "../core/validate"
import { createRouter } from "../hono"

const CACHE_TTL_MS = 60 * 60 * 1000

export const usageRoutes = createRouter()

export async function computeUsage(bucket: R2Bucket): Promise<UsageResponse> {
  const usage: UsageResponse = {
    objects: 0,
    bytes: 0,
    internalObjects: 0,
    internalBytes: 0,
    updatedAt: "",
  }
  let cursor: string | undefined
  do {
    const listing = await bucket.list({
      cursor,
      include: ["httpMetadata", "customMetadata"],
    })
    for (const object of listing.objects) {
      if (isInternalKey(object.key)) {
        usage.internalObjects++
        usage.internalBytes += object.size
      } else if (!isDirectoryMarker(object)) {
        usage.objects++
        usage.bytes += object.size
      }
    }
    cursor = listing.truncated ? listing.cursor : undefined
  } while (cursor)
  usage.updatedAt = new Date().toISOString()
  return usage
}

usageRoutes.get("/", async (c) => {
  requireOwner(c.get("principal"))
  const refresh = isTruthyParam(new URL(c.req.url).searchParams.get("refresh"))
  if (!refresh) {
    const cached = await c.env.BUCKET.get(R2_KEYS.usage)
    if (cached) {
      try {
        const parsed = (await cached.json()) as UsageResponse
        if (Date.now() - Date.parse(parsed.updatedAt) < CACHE_TTL_MS)
          return json(parsed)
      } catch {
        // recompute
      }
    }
  }
  const usage = await computeUsage(c.env.BUCKET)
  await c.env.BUCKET.put(R2_KEYS.usage, JSON.stringify(usage), {
    httpMetadata: { contentType: "application/json" },
  })
  return json(usage)
})
