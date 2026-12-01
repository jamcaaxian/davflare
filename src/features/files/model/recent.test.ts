import { describe, expect, it } from "vitest"

import { groupRecent, recentBucket } from "./recent"
import type { RecentEntry } from "./stores"

// Wednesday 2026-11-25 15:00 local time.
const NOW = new Date(2026, 10, 25, 15, 0, 0).getTime()
const at = (day: number, hour = 10) => new Date(2026, 10, day, hour).getTime()

function entry(key: string, openedAt: number): RecentEntry {
  return {
    key,
    name: key,
    isDir: false,
    size: 1,
    etag: null,
    uploaded: null,
    updated: null,
    openedAt,
  }
}

describe("recent", () => {
  it("buckets by local day and week (weeks start on Monday)", () => {
    expect(recentBucket(at(25, 0), NOW)).toBe("today")
    expect(recentBucket(at(24, 23), NOW)).toBe("yesterday")
    expect(recentBucket(at(23, 9), NOW)).toBe("thisWeek")
    expect(recentBucket(at(22, 9), NOW)).toBe("earlier")
  })

  it("groups newest first and leaves empty groups out", () => {
    const groups = groupRecent(
      [
        entry("old", at(1)),
        entry("today-a", at(25, 9)),
        entry("today-b", at(25, 14)),
      ],
      NOW
    )
    expect(groups.map((group) => group.bucket)).toEqual(["today", "earlier"])
    expect(groups[0].entries.map((each) => each.key)).toEqual([
      "today-b",
      "today-a",
    ])
  })
})
