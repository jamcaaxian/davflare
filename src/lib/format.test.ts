import { describe, expect, it } from "vitest"

import { formatBytes, formatDate, formatRelativeTime, toDate } from "./format"

describe("formatBytes", () => {
  it("uses binary multiples with sensible precision", () => {
    expect(formatBytes(0, "en")).toBe("0 B")
    expect(formatBytes(512, "en")).toBe("512 B")
    expect(formatBytes(1536, "en")).toBe("1.5 KB")
    expect(formatBytes(134217728, "en")).toBe("128 MB")
    expect(formatBytes(5 * 1024 ** 3, "en")).toBe("5 GB")
    expect(formatBytes(12.34 * 1024 ** 2, "en")).toBe("12.3 MB")
  })

  it("rejects nonsense", () => {
    expect(formatBytes(-1, "en")).toBe("")
    expect(formatBytes(Number.NaN, "en")).toBe("")
    expect(formatBytes(null, "en")).toBe("")
  })
})

describe("formatRelativeTime", () => {
  const now = new Date(2026, 10, 7, 15, 0, 0).getTime()

  it("says just now for the last few seconds", () => {
    expect(formatRelativeTime(now - 10_000, "en", now)).toBe("Just now")
    expect(formatRelativeTime(now - 10_000, "zh", now)).toBe("刚刚")
  })

  it("uses minutes, hours and calendar days", () => {
    expect(formatRelativeTime(now - 5 * 60_000, "en", now)).toMatch(/5 min/)
    expect(formatRelativeTime(now - 3 * 3_600_000, "en", now)).toMatch(/3 hr/)
    expect(
      formatRelativeTime(new Date(2026, 10, 6, 9, 0).getTime(), "en", now)
    ).toBe("yesterday")
    expect(
      formatRelativeTime(new Date(2026, 10, 6, 9, 0).getTime(), "zh", now)
    ).toBe("昨天")
  })

  it("falls back to a date after a week", () => {
    expect(formatRelativeTime(new Date(2026, 9, 1).getTime(), "en", now)).toBe(
      "Oct 1"
    )
  })

  it("handles missing values", () => {
    expect(formatRelativeTime(null, "en", now)).toBe("")
    expect(formatRelativeTime("not a date", "en", now)).toBe("")
  })
})

describe("formatDate", () => {
  const now = new Date(2026, 10, 7).getTime()

  it("omits the current year", () => {
    expect(formatDate(new Date(2026, 2, 3), "en", now)).toBe("Mar 3")
    expect(formatDate(new Date(2024, 2, 3), "en", now)).toBe("Mar 3, 2024")
  })
})

describe("toDate", () => {
  it("parses ISO strings and rejects empties", () => {
    expect(toDate("2026-11-07T00:00:00Z")?.toISOString()).toBe(
      "2026-11-07T00:00:00.000Z"
    )
    expect(toDate("")).toBeNull()
    expect(toDate(undefined)).toBeNull()
  })
})
