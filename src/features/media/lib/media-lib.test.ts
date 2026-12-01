import { describe, expect, it } from "vitest"

import { dayKey, groupByMonthAndDay, itemDate } from "./dates"
import { cameraName, exifDateToIso, exifToMeta, formatExposure } from "./exif"
import { imageSize, orientedSize } from "./image-size"
import { isThumbnailable, previewKind } from "./kinds"
import { justify, rowOffsets } from "./layout"
import {
  containRect,
  fitWithin,
  pickThumbSize,
  targetRowHeight,
} from "./sizing"

describe("justify", () => {
  const options = { width: 1000, targetHeight: 200, gap: 6 }

  it("fills full rows exactly and keeps the last row at the target height", () => {
    const rows = justify([1.5, 1.5, 1.5, 1.5, 1.5, 1.5, 1.5], options)
    for (const row of rows.slice(0, -1)) {
      const used =
        row.widths.reduce((sum, w) => sum + w, 0) +
        options.gap * (row.widths.length - 1)
      expect(used).toBe(options.width)
      expect(row.height).toBeGreaterThan(150)
      expect(row.height).toBeLessThan(260)
    }
    const last = rows[rows.length - 1]!
    expect(last.height).toBeLessThanOrEqual(200)
    expect(rows.flatMap((row) => row.widths)).toHaveLength(7)
    expect(rows[0]!.start).toBe(0)
    expect(rows[rows.length - 1]!.end).toBe(7)
  })

  it("does not let a panorama squash a row", () => {
    const rows = justify([1.5, 1.5, 1.5, 3, 1.5, 1.5], options)
    for (const row of rows) expect(row.height).toBeGreaterThan(120)
  })

  it("clamps extreme and unknown aspect ratios", () => {
    const rows = justify([50, 0, Number.NaN, 0.01], { ...options, width: 300 })
    expect(rows.every((row) => row.widths.every((w) => w > 0))).toBe(true)
  })

  it("handles empty input and narrow containers", () => {
    expect(justify([], options)).toEqual([])
    expect(justify([1], { ...options, width: 0 })).toEqual([])
    const narrow = justify([3], { width: 390, targetHeight: 160, gap: 3 })
    expect(narrow[0]).toMatchObject({ height: 130, widths: [390] })
  })

  it("computes offsets", () => {
    expect(
      rowOffsets({ start: 0, end: 3, height: 100, widths: [100, 200, 50] }, 6)
    ).toEqual([0, 106, 312])
  })
})

describe("sizing", () => {
  it("scales the row height with the container", () => {
    expect(targetRowHeight(390)).toBe(160)
    expect(targetRowHeight(1100)).toBe(230)
    expect(targetRowHeight(3000)).toBe(260)
  })

  it("picks the thumbnail size that stays sharp", () => {
    expect(pickThumbSize(200, 2)).toBe("grid")
    expect(pickThumbSize(300, 2)).toBe("view")
    expect(pickThumbSize(500, 1)).toBe("grid")
  })

  it("fits without upscaling and contains", () => {
    expect(fitWithin(4000, 3000, 1920)).toEqual({ width: 1920, height: 1440 })
    expect(fitWithin(300, 200, 1920)).toEqual({ width: 300, height: 200 })
    expect(containRect(2, { width: 1000, height: 1000 })).toEqual({
      width: 1000,
      height: 500,
      left: 0,
      top: 250,
    })
  })
})

describe("dates", () => {
  it("prefers the capture time, then mtime, then upload time", () => {
    expect(
      dayKey(
        itemDate({
          media: { taken: "2023-07-04T09:00:00" },
          uploaded: "2026-01-01T00:00:00Z",
        })
      )
    ).toBe("2023-07-04")
    expect(
      itemDate({
        mtime: "2022-01-02T03:04:05.000Z",
        uploaded: "2026-01-01T00:00:00Z",
      }).toISOString()
    ).toBe("2022-01-02T03:04:05.000Z")
    expect(itemDate({}).getTime()).toBe(0)
  })

  it("groups newest first by month and day", () => {
    const items = [
      { id: "a", taken: "2024-05-01T10:00:00" },
      { id: "b", taken: "2024-06-12T08:00:00" },
      { id: "c", taken: "2024-05-01T18:00:00" },
      { id: "d", taken: "2024-05-03T12:00:00" },
    ]
    const months = groupByMonthAndDay(items, (item) => new Date(item.taken))
    expect(months.map((month) => month.key)).toEqual(["2024-06", "2024-05"])
    expect(months[1]!.days.map((day) => day.key)).toEqual([
      "2024-05-03",
      "2024-05-01",
    ])
    expect(months[1]!.days[1]!.items.map((item) => item.id)).toEqual(["c", "a"])
    expect(months[1]!.count).toBe(3)
  })
})

describe("exif", () => {
  it("turns EXIF dates into ISO strings, floating unless an offset is known", () => {
    expect(exifDateToIso("2024:05:01 18:30:12")).toBe("2024-05-01T18:30:12")
    expect(exifDateToIso("2024:05:01 18:30:12", "+08:00")).toBe(
      "2024-05-01T18:30:12+08:00"
    )
    expect(exifDateToIso("0000:00:00 00:00:00")).toBeUndefined()
    expect(exifDateToIso("garbage")).toBeUndefined()
  })

  it("formats exposure and camera names", () => {
    expect(formatExposure(0.004)).toBe("1/250")
    expect(formatExposure(2.5)).toBe("2.5s")
    expect(formatExposure(0)).toBeUndefined()
    expect(cameraName("Canon", "Canon EOS R5")).toBe("Canon EOS R5")
    expect(cameraName("FUJIFILM", "X100V")).toBe("FUJIFILM X100V")
    expect(cameraName("Apple\0", " iPhone 15 Pro ")).toBe("Apple iPhone 15 Pro")
  })

  it("maps raw EXIF to index metadata", () => {
    expect(
      exifToMeta({
        Make: "SONY",
        Model: "ILCE-7M4",
        LensModel: "FE 35mm F1.8",
        ISOSpeedRatings: [400],
        FNumber: 1.8,
        ExposureTime: 1 / 125,
        FocalLength: 35,
        DateTimeOriginal: "2023:10:21 16:42:09",
        OffsetTimeOriginal: "+09:00",
        GPSLatitude: [35, 39, 29.2],
        GPSLatitudeRef: "N",
        GPSLongitude: [139, 42, 3.6],
        GPSLongitudeRef: "E",
      })
    ).toEqual({
      taken: "2023-10-21T16:42:09+09:00",
      camera: "SONY ILCE-7M4",
      lens: "FE 35mm F1.8",
      iso: 400,
      fNumber: 1.8,
      exposure: "1/125",
      focalLength: 35,
      gps: { lat: 35.658111, lng: 139.701 },
    })
    expect(exifToMeta(null)).toEqual({})
    expect(exifToMeta({ latitude: 0, longitude: 0 })).toEqual({})
  })
})

describe("imageSize", () => {
  const bytes = (...values: number[]) =>
    new Uint8Array([...values, ...new Array(64).fill(0)])

  it("reads PNG, GIF, WebP and BMP headers", () => {
    const png = bytes(
      0x89,
      0x50,
      0x4e,
      0x47,
      0x0d,
      0x0a,
      0x1a,
      0x0a,
      0,
      0,
      0,
      13,
      0x49,
      0x48,
      0x44,
      0x52,
      0,
      0,
      0x0f,
      0xa0,
      0,
      0,
      0x0b,
      0xb8
    )
    expect(imageSize(png)).toEqual({ width: 4000, height: 3000 })
    const gif = bytes(
      0x47,
      0x49,
      0x46,
      0x38,
      0x39,
      0x61,
      0x40,
      0x01,
      0xf0,
      0x00
    )
    expect(imageSize(gif)).toEqual({ width: 320, height: 240 })
    const vp8x = bytes(
      ...[..."RIFF"].map((c) => c.charCodeAt(0)),
      0,
      0,
      0,
      0,
      ...[..."WEBPVP8X"].map((c) => c.charCodeAt(0)),
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0x7f,
      0x07,
      0,
      0x37,
      0x04,
      0
    )
    expect(imageSize(vp8x)).toEqual({ width: 1920, height: 1080 })
    const bmp = bytes(
      0x42,
      0x4d,
      ...new Array(16).fill(0),
      0x20,
      0,
      0,
      0,
      0xf0,
      0xff,
      0xff,
      0xff
    )
    expect(imageSize(bmp)).toEqual({ width: 32, height: 16 })
  })

  it("walks JPEG markers to the SOF frame", () => {
    const jpeg = bytes(
      0xff,
      0xd8, // SOI
      0xff,
      0xe1,
      0x00,
      0x08,
      1,
      2,
      3,
      4,
      5,
      6, // APP1 (6 bytes payload)
      0xff,
      0xc0,
      0x00,
      0x11,
      0x08,
      0x0b,
      0xd0,
      0x0f,
      0xc0 // SOF0: height 3024, width 4032
    )
    expect(imageSize(jpeg)).toEqual({ width: 4032, height: 3024 })
  })

  it("reads the ispe box of HEIC/AVIF and rotates for orientations 5–8", () => {
    const heic = bytes(
      0,
      0,
      0,
      0x18,
      ...[..."ftypheic"].map((c) => c.charCodeAt(0)),
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0x14,
      ...[..."ispe"].map((c) => c.charCodeAt(0)),
      0,
      0,
      0,
      0,
      0,
      0,
      0x0f,
      0xc0,
      0,
      0,
      0x0b,
      0xd0
    )
    expect(imageSize(heic)).toEqual({ width: 4032, height: 3024 })
    expect(orientedSize({ width: 4032, height: 3024 }, 6)).toEqual({
      width: 3024,
      height: 4032,
    })
    expect(orientedSize({ width: 4032, height: 3024 }, 1)).toEqual({
      width: 4032,
      height: 3024,
    })
    expect(imageSize(new Uint8Array(4))).toBeNull()
  })
})

describe("kinds", () => {
  it("classifies previews", () => {
    expect(previewKind({ name: "a.JPG" })).toBe("image")
    expect(previewKind({ name: "a.heic" })).toBe("image")
    expect(previewKind({ name: "a.dng" })).toBe("other")
    expect(previewKind({ name: "clip.mov" })).toBe("video")
    expect(previewKind({ name: "song.flac" })).toBe("audio")
    expect(previewKind({ name: "doc.pdf" })).toBe("pdf")
    expect(previewKind({ name: "README.md" })).toBe("markdown")
    expect(previewKind({ name: "main.ts" })).toBe("text")
    expect(previewKind({ name: "data", contentType: "application/json" })).toBe(
      "text"
    )
    expect(previewKind({ name: "archive.zip" })).toBe("other")
    expect(previewKind({ name: "Photos", isDir: true })).toBe("other")
  })

  it("knows what can be thumbnailed", () => {
    expect(isThumbnailable({ name: "a.png" })).toBe(true)
    expect(isThumbnailable({ name: "a.mp4" })).toBe(true)
    expect(isThumbnailable({ name: "a.cr3" })).toBe(false)
    expect(isThumbnailable({ name: "a.svg" })).toBe(false)
    expect(isThumbnailable({ name: "a.pdf" })).toBe(false)
  })
})
