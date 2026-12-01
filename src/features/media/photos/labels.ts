import { intlLocale, type Locale } from "@/lib/i18n/core"

/**
 * Timeline headings. Months always carry the year ("2024年11月", "November 2024"); days drop it
 * in the current year and read "Today" / "Yesterday" when they can.
 */
export function monthLabel(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    year: "numeric",
    month: "long",
  }).format(date)
}

export function shortMonthLabel(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { month: "short" }).format(
    date
  )
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

export function dayLabel(
  date: Date,
  locale: Locale,
  words: { today: string; yesterday: string },
  now: Date = new Date()
): string {
  if (sameDay(date, now)) return words.today
  const yesterday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 1
  )
  if (sameDay(date, yesterday)) return words.yesterday
  return new Intl.DateTimeFormat(intlLocale(locale), {
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(date)
}
