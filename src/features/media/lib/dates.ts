/**
 * Timeline dates. A photo's date is when it was taken (EXIF, a floating local time), else its
 * logical modification time, else its upload time. Grouping uses the viewer's local calendar.
 */
export interface Datable {
  media?: { taken?: string } | undefined
  mtime?: string | null | undefined
  uploaded?: string | null | undefined
}

export function itemDate(item: Datable): Date {
  for (const value of [item.media?.taken, item.mtime, item.uploaded]) {
    if (!value) continue
    const date = new Date(value)
    if (!Number.isNaN(date.getTime())) return date
  }
  return new Date(0)
}

export interface DayGroup<T> {
  /** `YYYY-MM-DD` in local time. */
  key: string
  date: Date
  items: T[]
}

export interface MonthGroup<T> {
  /** `YYYY-MM` in local time. */
  key: string
  date: Date
  days: DayGroup<T>[]
  count: number
}

const pad = (n: number) => String(n).padStart(2, "0")

export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function monthKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`
}

/** Newest first, grouped by month then day. Items are sorted here (stable for equal dates). */
export function groupByMonthAndDay<T>(items: readonly T[], dateOf: (item: T) => Date): MonthGroup<T>[] {
  const dated = items.map((item) => ({ item, date: dateOf(item) }))
  dated.sort((a, b) => b.date.getTime() - a.date.getTime())
  const months: MonthGroup<T>[] = []
  for (const { item, date } of dated) {
    const mKey = monthKey(date)
    let month = months[months.length - 1]
    if (!month || month.key !== mKey) {
      month = { key: mKey, date: new Date(date.getFullYear(), date.getMonth(), 1), days: [], count: 0 }
      months.push(month)
    }
    const dKey = dayKey(date)
    let day = month.days[month.days.length - 1]
    if (!day || day.key !== dKey) {
      day = { key: dKey, date: new Date(date.getFullYear(), date.getMonth(), date.getDate()), items: [] }
      month.days.push(day)
    }
    day.items.push(item)
    month.count++
  }
  return months
}
