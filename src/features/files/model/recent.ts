import type { RecentEntry } from "./stores"

export type RecentBucket = "today" | "yesterday" | "thisWeek" | "earlier"

const DAY = 24 * 60 * 60 * 1000

function startOfDay(at: number): number {
  const date = new Date(at)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

/** Monday 00:00 of the week containing `at` (local time). */
function startOfWeek(at: number): number {
  const date = new Date(startOfDay(at))
  const sinceMonday = (date.getDay() + 6) % 7
  return date.getTime() - sinceMonday * DAY
}

export function recentBucket(openedAt: number, now: number): RecentBucket {
  const today = startOfDay(now)
  if (openedAt >= today) return "today"
  if (openedAt >= today - DAY) return "yesterday"
  if (openedAt >= startOfWeek(now)) return "thisWeek"
  return "earlier"
}

/** Entries grouped by when they were opened, newest first, empty groups left out. */
export function groupRecent(
  entries: readonly RecentEntry[],
  now = Date.now()
): Array<{ bucket: RecentBucket; entries: RecentEntry[] }> {
  const order: RecentBucket[] = ["today", "yesterday", "thisWeek", "earlier"]
  const groups = new Map<RecentBucket, RecentEntry[]>(
    order.map((bucket) => [bucket, []])
  )
  for (const entry of [...entries].sort((a, b) => b.openedAt - a.openedAt)) {
    groups.get(recentBucket(entry.openedAt, now))!.push(entry)
  }
  return order
    .filter((bucket) => groups.get(bucket)!.length > 0)
    .map((bucket) => ({ bucket, entries: groups.get(bucket)! }))
}
