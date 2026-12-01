import type { ListItem } from "@shared/api"
import { describe, expect, it } from "vitest"

import { itemDate } from "../lib/dates"
import { mediaKind, previewKind } from "../lib/kinds"
import {
  formatGps,
  formatMegapixels,
  hasCameraDetails,
  photoDetails,
} from "../lib/photo-details"
import { dayLabel, monthLabel } from "./labels"
import {
  buildTimeline,
  lastAtOrAbove,
  markAt,
  photoToListItem,
  scrubberMarks,
  timelineMetrics,
  visibleYearLabels,
} from "./timeline-layout"

function photo(
  key: string,
  when: { taken?: string; mtime?: string; uploaded?: string },
  aspect = 1.5
): ListItem {
  return {
    key,
    name: key.slice(key.lastIndexOf("/") + 1),
    size: 1000,
    isDir: false,
    uploaded: when.uploaded ?? "2020-01-01T00:00:00Z",
    updated: when.uploaded ?? "2020-01-01T00:00:00Z",
    etag: `"${key}"`,
    contentType: "image/jpeg",
    mtime: when.mtime,
    media: { w: Math.round(aspect * 1000), h: 1000, taken: when.taken },
  }
}

const OPTIONS = {
  width: 1000,
  gap: 6,
  targetHeight: 200,
  ...timelineMetrics(1000),
}
const aspect = (item: ListItem) => item.media!.w / item.media!.h

describe("timeline layout", () => {
  const items = [
    photo("a.jpg", { taken: "2026-11-24T09:00:00" }),
    photo("b.jpg", { mtime: "2026-11-24T18:00:00" }),
    photo("c.jpg", { uploaded: "2026-10-02T12:00:00" }),
    photo("d.jpg", { taken: "2025-12-31T23:00:00" }),
    photo("e.jpg", {
      taken: "2026-11-23T10:00:00",
      mtime: "2020-05-05T00:00:00",
    }),
  ]
  const layout = buildTimeline(items, aspect, itemDate, OPTIONS)

  it("dates by capture time, then modification, then upload, newest first", () => {
    expect(layout.items.map((item) => item.name)).toEqual([
      "b.jpg",
      "a.jpg",
      "e.jpg",
      "c.jpg",
      "d.jpg",
    ])
  })

  it("keeps a capture time on the date it was taken, wherever it is viewed", () => {
    const kyoto = itemDate({ media: { taken: "2026-11-24T06:42:10+09:00" } })
    expect([
      kyoto.getFullYear(),
      kyoto.getMonth(),
      kyoto.getDate(),
      kyoto.getHours(),
    ]).toEqual([2026, 10, 24, 6])
  })

  it("groups by month and day", () => {
    const headings = layout.rows
      .filter((row) => row.kind !== "photos")
      .map((row) => `${row.kind}:${row.key}`)
    expect(headings).toEqual([
      "month:m:2026-11",
      "day:d:2026-11-24",
      "day:d:2026-11-23",
      "month:m:2026-10",
      "day:d:2026-10-02",
      "month:m:2025-12",
      "day:d:2025-12-31",
    ])
    expect(layout.months.map((month) => month.count)).toEqual([3, 1, 1])
    const first = layout.days[0]!
    expect([first.start, first.end]).toEqual([0, 2])
  })

  it("stacks rows without gaps and justifies each day on its own", () => {
    let top = 0
    for (const row of layout.rows) {
      expect(row.top).toBe(top)
      top += row.height
    }
    expect(layout.height).toBe(top)
    const photoRows = layout.rows.filter((row) => row.kind === "photos")
    // Every item appears exactly once, in display order.
    const indices = photoRows.flatMap((row) =>
      row.kind === "photos" ? row.widths.map((_, i) => row.start + i) : []
    )
    expect(indices).toEqual([0, 1, 2, 3, 4])
    // Rows never mix days.
    for (const row of photoRows) {
      if (row.kind !== "photos") continue
      const day = layout.days.find(
        (d) => row.start >= d.start && row.start < d.end
      )!
      expect(row.start + row.widths.length).toBeLessThanOrEqual(day.end)
    }
  })

  it("lays out thousands of photos in one pass", () => {
    const many = Array.from({ length: 5000 }, (_, i) =>
      photo(
        `p${i}.jpg`,
        {
          taken: new Date(
            Date.UTC(2020, 0, 1) + i * 3_600_000 * 7
          ).toISOString(),
        },
        [1.5, 0.75, 1, 1.78][i % 4]
      )
    )
    const started = performance.now()
    const big = buildTimeline(many, aspect, itemDate, OPTIONS)
    expect(performance.now() - started).toBeLessThan(500)
    expect(big.items).toHaveLength(5000)
    expect(big.rows.length).toBeGreaterThan(big.days.length)
  })

  it("handles an empty or unmeasured container", () => {
    expect(buildTimeline([], aspect, itemDate, OPTIONS).rows).toEqual([])
    expect(
      buildTimeline(items, aspect, itemDate, { ...OPTIONS, width: 0 }).height
    ).toBe(0)
  })

  it("finds the row at a scroll offset", () => {
    expect(lastAtOrAbove(layout.rows, -1)).toBe(-1)
    expect(lastAtOrAbove(layout.rows, 0)).toBe(0)
    const day = layout.days[1]!
    expect(layout.rows[lastAtOrAbove(layout.rows, day.top + 1)]).toBe(day)
    expect(lastAtOrAbove(layout.days, 1e9)).toBe(layout.days.length - 1)
  })
})

describe("scrubber", () => {
  const months = [
    { key: "2026-11", date: new Date(2026, 10, 1), count: 3, top: 0 },
    { key: "2026-10", date: new Date(2026, 9, 1), count: 1, top: 400 },
    { key: "2025-12", date: new Date(2025, 11, 1), count: 1, top: 800 },
    { key: "2025-11", date: new Date(2025, 10, 1), count: 1, top: 805 },
  ]

  it("places months linearly along the scroll range and marks year starts", () => {
    const marks = scrubberMarks(months, 1000)
    expect(marks.map((mark) => mark.position)).toEqual([0, 0.4, 0.8, 0.805])
    expect(marks.map((mark) => mark.yearStart)).toEqual([
      true,
      false,
      true,
      false,
    ])
  })

  it("drops year labels that would collide and maps positions back to months", () => {
    const marks = scrubberMarks(months, 1000)
    expect(visibleYearLabels(marks, 600).map((mark) => mark.key)).toEqual([
      "2026-11",
      "2025-12",
    ])
    expect(visibleYearLabels(marks, 20).map((mark) => mark.key)).toEqual([
      "2026-11",
    ])
    expect(markAt(marks, 0.5)?.key).toBe("2026-10")
    expect(markAt(marks, 0.99)?.key).toBe("2025-11")
    expect(markAt([], 0.5)).toBeUndefined()
  })
})

describe("timeline items and labels", () => {
  it("maps /api/photos items onto list items", () => {
    const item = photoToListItem({
      key: "Photos/Trip/a.jpg",
      size: 10,
      uploaded: "2026-01-01T00:00:00Z",
      etag: '"x"',
      contentType: "image/jpeg",
      media: { w: 3, h: 2 },
    })
    expect(item).toMatchObject({
      name: "a.jpg",
      isDir: false,
      updated: "2026-01-01T00:00:00Z",
      media: { w: 3, h: 2 },
    })
    expect(item.mtime).toBeUndefined()
  })

  it("does not take TypeScript sources for videos", () => {
    const source = { name: "deploy.ts", contentType: "video/mp2t" }
    expect(mediaKind(source)).toBeNull()
    expect(previewKind(source)).toBe("text")
    expect(mediaKind({ name: "clip.mts", contentType: "video/mp2t" })).toBe(
      "video"
    )
    expect(mediaKind({ name: "IMG_0001", contentType: "image/jpeg" })).toBe(
      "image"
    )
  })

  it("labels months and days", () => {
    const now = new Date(2026, 10, 24, 12)
    const words = { today: "Today", yesterday: "Yesterday" }
    expect(monthLabel(new Date(2026, 10, 1), "zh")).toBe("2026年11月")
    expect(monthLabel(new Date(2026, 10, 1), "en")).toBe("November 2026")
    expect(dayLabel(new Date(2026, 10, 24), "en", words, now)).toBe("Today")
    expect(dayLabel(new Date(2026, 10, 23), "en", words, now)).toBe("Yesterday")
    expect(dayLabel(new Date(2026, 9, 2), "en", words, now)).toBe(
      "Fri, October 2"
    )
    expect(dayLabel(new Date(2025, 11, 31), "zh", words, now)).toContain("2025")
  })
})

describe("photo details (EXIF → info panel)", () => {
  it("formats exposure values in photographic notation", () => {
    const details = photoDetails(
      {
        Make: "FUJIFILM",
        Model: "X100VI",
        LensModel: "Fujinon 23mm F2",
        FNumber: 2.8,
        ExposureTime: 0.004,
        ISO: 400,
        FocalLength: 23,
        FocalLengthIn35mmFormat: 35,
        DateTimeOriginal: "2026:11:24 06:42:10",
        OffsetTimeOriginal: "+09:00",
        latitude: 34.967146,
        longitude: 135.772695,
      },
      { width: 6240, height: 4160 }
    )
    expect(details).toEqual({
      camera: "FUJIFILM X100VI",
      lens: "Fujinon 23mm F2",
      aperture: "ƒ/2.8",
      shutter: "1/250 s",
      iso: "ISO 400",
      focalLength: "23 mm (35 mm)",
      taken: "2026-11-24T06:42:10+09:00",
      offset: "+09:00",
      width: 6240,
      height: 4160,
      megapixels: "26 MP",
      gps: { lat: 34.967146, lng: 135.772695, text: "34.9671° N, 135.7727° E" },
    })
    expect(hasCameraDetails(details)).toBe(true)
  })

  it("swaps dimensions for rotated photos and falls back to the photo index", () => {
    const rotated = photoDetails(
      { Orientation: 6, ExposureTime: 2.5 },
      { width: 4032, height: 3024 }
    )
    expect([rotated.width, rotated.height]).toEqual([3024, 4032])
    expect(rotated.shutter).toBe("2.5 s")
    const indexed = photoDetails(null, null, {
      w: 1600,
      h: 1067,
      taken: "2024-05-01T18:30:00",
    })
    expect(indexed).toEqual({
      taken: "2024-05-01T18:30:00",
      width: 1600,
      height: 1067,
      megapixels: "1.7 MP",
    })
    expect(hasCameraDetails(indexed)).toBe(false)
  })

  it("formats coordinates and megapixels", () => {
    expect(formatGps(-33.8568, -151.2153)).toBe("33.8568° S, 151.2153° W")
    expect(formatMegapixels(4032, 3024)).toBe("12 MP")
    expect(formatMegapixels(100, 100)).toBeUndefined()
  })
})
