import type { CollectView } from "@shared/api"

/** Share of a limit already used, clamped to 0–100 (unknown or zero limits read as empty). */
export function usagePercent(used: number, limit: number): number {
  if (
    !Number.isFinite(used) ||
    !Number.isFinite(limit) ||
    limit <= 0 ||
    used <= 0
  )
    return 0
  return Math.min(100, Math.round((used / limit) * 100))
}

/** Which limit is closest to being reached (decides the colour of the usage bars). */
export function usageTone(percent: number): "ok" | "warn" | "full" {
  return percent >= 100 ? "full" : percent >= 80 ? "warn" : "ok"
}

export type RequestFilter = "all" | "active" | "closed"

export function matchesRequest(
  request: CollectView,
  query: string,
  filter: RequestFilter
): boolean {
  if (filter === "active" && request.status !== "active") return false
  if (filter === "closed" && request.status === "active") return false
  const needle = query.trim().toLowerCase()
  return (
    needle === "" ||
    request.name.toLowerCase().includes(needle) ||
    request.note.toLowerCase().includes(needle) ||
    request.folder.toLowerCase().includes(needle)
  )
}
