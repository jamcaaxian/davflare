/**
 * Storage usage. New in v2.
 *
 * GET /api/usage   owner → 200 UsageResponse. Computed by walking the bucket, cached at
 *                  `_$flaredrive$/stats/usage.json` for an hour (`?refresh=1` recomputes).
 */
export interface UsageResponse {
  /** User objects (excludes the internal tree and directory markers). */
  objects: number
  bytes: number
  /** Internal tree (thumbnails, trash copies, …). */
  internalObjects: number
  internalBytes: number
  updatedAt: string
}
