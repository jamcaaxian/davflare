import type { TrashItem, TrashRestoreResult } from "@shared/api"

/** The server's default `TRASH_RETENTION_DAYS`; shown until `/api/config` (`trashRetentionDays`) loads. */
export const DEFAULT_RETENTION_DAYS = 30

const DAY = 86_400_000

export type Purge =
  { kind: "days"; days: number } | { kind: "soon" } | { kind: "never" }

/**
 * Time before the item is purged automatically: whole days rounded up, "soon" within the last day,
 * or "never" when retention is off (negative `TRASH_RETENTION_DAYS`).
 */
export function purgeIn(
  deletedAt: string,
  now = Date.now(),
  retentionDays = DEFAULT_RETENTION_DAYS
): Purge {
  if (retentionDays < 0) return { kind: "never" }
  const deleted = Date.parse(deletedAt)
  const left =
    (Number.isFinite(deleted) ? deleted : now) + retentionDays * DAY - now
  if (left < DAY) return { kind: "soon" }
  return { kind: "days", days: Math.ceil(left / DAY) }
}

export type DayBucket =
  { kind: "today" } | { kind: "yesterday" } | { kind: "date"; date: Date }

export interface TrashGroup {
  id: string
  bucket: DayBucket
  items: TrashItem[]
}

const dayStart = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()

/** Newest deletion first, grouped by local calendar day (Today / Yesterday / that date). */
export function groupByDeletedDay(
  items: readonly TrashItem[],
  now = Date.now()
): TrashGroup[] {
  const today = dayStart(new Date(now))
  const sorted = [...items].sort(
    (a, b) => Date.parse(b.deletedAt) - Date.parse(a.deletedAt)
  )
  const groups: TrashGroup[] = []
  for (const item of sorted) {
    const date = new Date(item.deletedAt)
    const start = Number.isNaN(date.getTime()) ? 0 : dayStart(date)
    const id = String(start)
    let group = groups.find((each) => each.id === id)
    if (!group) {
      const diff = Math.round((today - start) / DAY)
      group = {
        id,
        bucket:
          diff <= 0
            ? { kind: "today" }
            : diff === 1
              ? { kind: "yesterday" }
              : { kind: "date", date: new Date(start) },
        items: [],
      }
      groups.push(group)
    }
    group.items.push(item)
  }
  return groups
}

export function filterTrash(
  items: readonly TrashItem[],
  query: string
): TrashItem[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return [...items]
  return items.filter(
    (item) =>
      item.name.toLowerCase().includes(needle) ||
      item.originalKey.toLowerCase().includes(needle)
  )
}

export interface RestoreSummary {
  restored: string[]
  conflicts: TrashRestoreResult[]
  errors: TrashRestoreResult[]
}

export function summarizeRestore(
  results: readonly TrashRestoreResult[]
): RestoreSummary {
  return {
    restored: results
      .filter((r) => r.status === "restored")
      .map((r) => r.trashKey),
    conflicts: results.filter((r) => r.status === "conflict"),
    errors: results.filter((r) => r.status === "error"),
  }
}
