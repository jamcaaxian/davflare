import { intlLocale, type Locale } from "@/lib/i18n/core"

export type DateInput = Date | string | number | null | undefined

export function toDate(input: DateInput): Date | null {
  if (input === null || input === undefined || input === "") return null
  const date = input instanceof Date ? input : new Date(input)
  return Number.isNaN(date.getTime()) ? null : date
}

const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB", "PB"] as const

/** Binary multiples (like the previous UI): 1536 → "1.5 KB", 134217728 → "128 MB". */
export function formatBytes(
  bytes: number | null | undefined,
  locale: Locale
): string {
  if (
    bytes === null ||
    bytes === undefined ||
    !Number.isFinite(bytes) ||
    bytes < 0
  )
    return ""
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024
    unit++
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1
  const number = new Intl.NumberFormat(intlLocale(locale), {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  }).format(value)
  return `${number} ${BYTE_UNITS[unit]}`
}

export function formatNumber(value: number, locale: Locale): string {
  return new Intl.NumberFormat(intlLocale(locale)).format(value)
}

const JUST_NOW: Record<Locale, string> = { zh: "刚刚", en: "Just now" }

/**
 * Human relative time: "Just now", "5 min ago", "Yesterday", "3 days ago", then an absolute date
 * once it is more than a week old (older relative times are harder to read than dates).
 */
export function formatRelativeTime(
  input: DateInput,
  locale: Locale,
  now: number = Date.now()
): string {
  const date = toDate(input)
  if (!date) return ""
  const diffSeconds = Math.round((date.getTime() - now) / 1000)
  const abs = Math.abs(diffSeconds)
  if (abs < 45) return JUST_NOW[locale]
  const rtf = new Intl.RelativeTimeFormat(intlLocale(locale), {
    numeric: "auto",
    style: "short",
  })
  if (abs < 3600) return rtf.format(Math.round(diffSeconds / 60), "minute")
  if (abs < 86400) return rtf.format(Math.round(diffSeconds / 3600), "hour")
  const dayDiff = calendarDayDiff(date, new Date(now))
  if (Math.abs(dayDiff) <= 6) return rtf.format(dayDiff, "day")
  return formatDate(date, locale, now)
}

function calendarDayDiff(date: Date, reference: Date): number {
  const a = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
  const b = Date.UTC(
    reference.getFullYear(),
    reference.getMonth(),
    reference.getDate()
  )
  return Math.round((a - b) / 86400000)
}

/** Dates omit the year when it is the current one. */
export function formatDate(
  input: DateInput,
  locale: Locale,
  now: number = Date.now()
): string {
  const date = toDate(input)
  if (!date) return ""
  const sameYear = date.getFullYear() === new Date(now).getFullYear()
  return new Intl.DateTimeFormat(intlLocale(locale), {
    year: sameYear ? undefined : "numeric",
    month: "short",
    day: "numeric",
  }).format(date)
}

export function formatDateTime(input: DateInput, locale: Locale): string {
  const date = toDate(input)
  if (!date) return ""
  return new Intl.DateTimeFormat(intlLocale(locale), {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date)
}
