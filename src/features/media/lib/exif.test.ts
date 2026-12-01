import { describe, expect, it } from "vitest"

import { exifToMeta, readExif } from "./exif"

/** A minimal JPEG whose APP1 carries IFD0 (Make, Model) and an EXIF IFD (date, ƒ-number, ISO). */
function jpegWithExif(): Uint8Array {
  const ascii = (text: string) => [...`${text}\0`].map((c) => c.charCodeAt(0))
  const make = ascii("FUJIFILM")
  const model = ascii("X100VI")
  const date = ascii("2026:11:24 06:42:10")
  const tiff: number[] = []
  const u16 = (v: number) => tiff.push(v & 0xff, (v >> 8) & 0xff)
  const u32 = (v: number) =>
    tiff.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff)
  const entry = (tag: number, type: number, count: number, value: number) => {
    u16(tag)
    u16(type)
    u32(count)
    u32(value)
  }
  // Header, IFD0 at 8 with 3 entries (12 bytes each) → data starts at 8 + 2 + 36 + 4 = 50.
  tiff.push(0x49, 0x49, 42, 0)
  u32(8)
  const ifd0Data = 50
  const exifIfd = ifd0Data + make.length + model.length
  u16(3)
  entry(0x010f, 2, make.length, ifd0Data)
  entry(0x0110, 2, model.length, ifd0Data + make.length)
  entry(0x8769, 4, 1, exifIfd)
  u32(0)
  tiff.push(...make, ...model)
  // EXIF IFD: 3 entries → its data starts after 2 + 36 + 4 bytes.
  const exifData = exifIfd + 42
  u16(3)
  entry(0x829d, 5, 1, exifData) // FNumber (rational)
  entry(0x8827, 3, 1, 400) // ISO (short, inline)
  entry(0x9003, 2, date.length, exifData + 8)
  u32(0)
  u32(28)
  u32(10)
  tiff.push(...date)
  const body = [...ascii("Exif"), 0, ...tiff]
  const length = body.length + 2
  return new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xe1,
    length >> 8,
    length & 0xff,
    ...body,
    0xff,
    0xd9,
  ])
}

describe("readExif", () => {
  it("reads the fields the app uses from a JPEG header (lite exifr build)", async () => {
    const raw = await readExif(jpegWithExif())
    expect(raw).toMatchObject({
      Make: "FUJIFILM",
      Model: "X100VI",
      FNumber: 2.8,
      ISO: 400,
      DateTimeOriginal: "2026:11:24 06:42:10",
    })
    expect(exifToMeta(raw)).toMatchObject({
      camera: "FUJIFILM X100VI",
      fNumber: 2.8,
      iso: 400,
      taken: "2026-11-24T06:42:10",
    })
  })

  it("returns null for files without EXIF", async () => {
    expect(await readExif(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBeNull()
  })
})
