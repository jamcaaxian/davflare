import type { ShareSummary } from "@shared/api"

import { isShareExpired } from "../api"

export type ShareFilter = "all" | "active" | "expired"

/** Case-insensitive match on the name and path, then the status filter; order is kept (newest first). */
export function filterShares(
  shares: readonly ShareSummary[],
  query: string,
  filter: ShareFilter,
  now = Date.now()
): ShareSummary[] {
  const needle = query.trim().toLowerCase()
  return shares.filter((share) => {
    if (filter === "active" && isShareExpired(share, now)) return false
    if (filter === "expired" && !isShareExpired(share, now)) return false
    return (
      needle === "" ||
      share.name.toLowerCase().includes(needle) ||
      share.key.toLowerCase().includes(needle)
    )
  })
}
