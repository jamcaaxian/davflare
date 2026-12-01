import type { ListItem } from "@shared/api"
import type { PhotoItem } from "@shared/api/photos"
import { basename } from "@shared/paths"

import { groupByMonthAndDay, itemDate } from "../lib/dates"
import { justify, rowOffsets } from "../lib/layout"

/**
 * The Photos timeline as a flat list of absolutely positioned rows — month headings, day headings
 * and justified photo rows (each day is its own justified block) — so it can be virtualised with
 * exact sizes and scrubbed by month.
 */
export type TimelineRow =
  | {
      kind: "month"
      key: string
      date: Date
      count: number
      top: number
      height: number
    }
  | {
      kind: "day"
      key: string
      date: Date
      /** Index range of the day's items in `items` (display order). */
      start: number
      end: number
      top: number
      height: number
    }
  | {
      kind: "photos"
      key: string
      day: string
      /** Index of the row's first item in `items`. */
      start: number
      widths: number[]
      offsets: number[]
      top: number
      height: number
      /** Height of the photos themselves (`height` includes the gap below). */
      photoHeight: number
    }

export interface TimelineMonth {
  key: string
  date: Date
  count: number
  top: number
}

export interface TimelineLayout<T> {
  rows: TimelineRow[]
  /** Items in display order (newest first). */
  items: T[]
  months: TimelineMonth[]
  /** Day heading rows in order (for the pinned date). */
  days: Array<Extract<TimelineRow, { kind: "day" }>>
  height: number
}

export interface TimelineOptions {
  width: number
  gap: number
  targetHeight: number
  monthHeight: number
  /** Heading height of a month that follows another (includes the space between them). */
  monthGapHeight: number
  dayHeight: number
}

/** Responsive sizes: tighter headings on phones. */
export function timelineMetrics(
  width: number
): Omit<TimelineOptions, "width" | "gap" | "targetHeight"> {
  const phone = width < 640
  return phone
    ? { monthHeight: 52, monthGapHeight: 76, dayHeight: 40 }
    : { monthHeight: 60, monthGapHeight: 92, dayHeight: 46 }
}

export function buildTimeline<T>(
  input: readonly T[],
  aspectOf: (item: T) => number,
  dateOf: (item: T) => Date,
  options: TimelineOptions
): TimelineLayout<T> {
  const { width, gap, targetHeight, monthHeight, monthGapHeight, dayHeight } =
    options
  const rows: TimelineRow[] = []
  const items: T[] = []
  const months: TimelineMonth[] = []
  const days: TimelineLayout<T>["days"] = []
  if (width <= 0) return { rows, items, months, days, height: 0 }

  let top = 0
  for (const month of groupByMonthAndDay(input, dateOf)) {
    const height = months.length === 0 ? monthHeight : monthGapHeight
    rows.push({
      kind: "month",
      key: `m:${month.key}`,
      date: month.date,
      count: month.count,
      top,
      height,
    })
    months.push({ key: month.key, date: month.date, count: month.count, top })
    top += height
    for (const day of month.days) {
      const start = items.length
      items.push(...day.items)
      const dayRow = {
        kind: "day" as const,
        key: `d:${day.key}`,
        date: day.date,
        start,
        end: items.length,
        top,
        height: dayHeight,
      }
      rows.push(dayRow)
      days.push(dayRow)
      top += dayHeight
      const justified = justify(day.items.map(aspectOf), {
        width,
        targetHeight,
        gap,
      })
      for (const row of justified) {
        rows.push({
          kind: "photos",
          key: `p:${day.key}:${row.start}`,
          day: day.key,
          start: start + row.start,
          widths: row.widths,
          offsets: rowOffsets(row, gap),
          top,
          height: row.height + gap,
          photoHeight: row.height,
        })
        top += row.height + gap
      }
    }
  }
  return { rows, items, months, days, height: top }
}

/** Index of the last entry whose `top` is at or above `y` (-1 when `y` is above the first). */
export function lastAtOrAbove<R extends { top: number }>(
  entries: readonly R[],
  y: number
): number {
  let low = 0
  let high = entries.length - 1
  let found = -1
  while (low <= high) {
    const mid = (low + high) >> 1
    if (entries[mid]!.top <= y) {
      found = mid
      low = mid + 1
    } else {
      high = mid - 1
    }
  }
  return found
}

/* —— Scrubber ————————————————————————————————————————————————————————————————————— */

export interface ScrubberMark {
  key: string
  date: Date
  /** 0–1 position on the track. */
  position: number
  /** First month of its year (gets a year label). */
  yearStart: boolean
  /** Content offset to scroll to. */
  top: number
}

/**
 * Months on a linear track: the track maps the timeline's scroll range, so a month's mark sits
 * where scrolling would take it. `scrollable` = content height − viewport height.
 */
export function scrubberMarks(
  months: readonly TimelineMonth[],
  scrollable: number
): ScrubberMark[] {
  const range = Math.max(1, scrollable)
  let year = Number.NaN
  return months.map((month) => {
    const y = month.date.getFullYear()
    const mark = {
      key: month.key,
      date: month.date,
      position: Math.min(1, Math.max(0, month.top / range)),
      yearStart: y !== year,
      top: month.top,
    }
    year = y
    return mark
  })
}

/** Year labels that fit: drops a label closer than `minGap` px to the previous one shown. */
export function visibleYearLabels(
  marks: readonly ScrubberMark[],
  trackHeight: number,
  minGap = 22
): ScrubberMark[] {
  const shown: ScrubberMark[] = []
  for (const mark of marks) {
    if (!mark.yearStart) continue
    const previous = shown[shown.length - 1]
    if (previous && (mark.position - previous.position) * trackHeight < minGap)
      continue
    shown.push(mark)
  }
  return shown
}

/**
 * The month a track position (0–1) points at: the last one at or above it. `tolerance` (also
 * 0–1) lets a pointer just above a mark — a click on its label — still pick that mark.
 */
export function markAt(
  marks: readonly ScrubberMark[],
  position: number,
  tolerance = 0
): ScrubberMark | undefined {
  if (marks.length === 0) return undefined
  let found = marks[0]!
  for (const mark of marks) {
    if (mark.position <= position + tolerance + 1e-9) found = mark
    else break
  }
  return found
}

/* —— Items ————————————————————————————————————————————————————————————————————————— */

/** `/api/photos` items in the shape the rest of the app (thumbnails, lightbox, actions) uses. */
export function photoToListItem(photo: PhotoItem): ListItem {
  const item: ListItem = {
    key: photo.key,
    name: basename(photo.key),
    size: photo.size,
    isDir: false,
    uploaded: photo.uploaded,
    updated: photo.uploaded,
    etag: photo.etag,
    contentType: photo.contentType,
  }
  if (photo.thumbnail) item.thumbnail = photo.thumbnail
  if (photo.mtime) item.mtime = photo.mtime
  if (photo.media) item.media = photo.media
  return item
}

export { itemDate }
