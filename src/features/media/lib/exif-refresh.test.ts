import { afterEach, describe, expect, it, vi } from "vitest"

import { configureApi } from "@/lib/api"

import { refreshStaleExif, resetExifRefresh } from "./exif-refresh"

const readExif = vi.hoisted(() => vi.fn())
const queuePhotoMeta = vi.hoisted(() => vi.fn())
const learnMedia = vi.hoisted(() => vi.fn())

vi.mock("./exif", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./exif")>()),
  readExif,
}))
vi.mock("./meta-batcher", () => ({ queuePhotoMeta }))
vi.mock("./thumb-store", () => ({ learnMedia }))

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe("refreshStaleExif", () => {
  afterEach(() => {
    resetExifRefresh()
    vi.clearAllMocks()
    configureApi({ mode: "web" })
  })

  it("re-reads stale entries once and rewrites them with the pipeline version", async () => {
    readExif.mockResolvedValue({
      DateTimeOriginal: "2024:05:01 18:30:00",
      Make: "FUJIFILM",
      Model: "X100V",
    })
    const source = {
      key: "Trips/a.jpg",
      etag: "e1",
      media: { w: 4000, h: 3000, exifStale: true as const },
    }
    refreshStaleExif(source)
    refreshStaleExif(source)
    await flush()
    expect(readExif).toHaveBeenCalledTimes(1)
    expect(readExif.mock.calls[0]![0]).toBe("/webdav/Trips/a.jpg")
    expect(queuePhotoMeta).toHaveBeenCalledWith("Trips", "a.jpg", {
      etag: "e1",
      w: 4000,
      h: 3000,
      taken: "2024-05-01T18:30:00",
      camera: "FUJIFILM X100V",
      v: 2,
    })
    expect(learnMedia).toHaveBeenCalledWith("e1", {
      w: 4000,
      h: 3000,
      taken: "2024-05-01T18:30:00",
    })
  })

  it("marks photos without EXIF as read, and leaves fresh entries alone", async () => {
    readExif.mockResolvedValue(null)
    refreshStaleExif({
      key: "shot.png",
      etag: "e2",
      media: { w: 10, h: 10, exifStale: true },
    })
    refreshStaleExif({ key: "new.jpg", etag: "e3", media: { w: 10, h: 10 } })
    await flush()
    expect(queuePhotoMeta).toHaveBeenCalledTimes(1)
    expect(queuePhotoMeta).toHaveBeenCalledWith("", "shot.png", {
      etag: "e2",
      w: 10,
      h: 10,
      v: 2,
    })
  })

  it("gives copies of one file in different folders their own entries", async () => {
    readExif.mockResolvedValue({ DateTimeOriginal: "2024:05:01 18:30:00" })
    const media = { w: 10, h: 10, exifStale: true as const }
    refreshStaleExif({ key: "Trips/a.jpg", etag: "same", media })
    refreshStaleExif({ key: "Backup/a.jpg", etag: "same", media })
    await flush()
    await flush()
    expect(queuePhotoMeta).toHaveBeenCalledTimes(2)
    expect(queuePhotoMeta.mock.calls.map((call) => call[0])).toEqual([
      "Trips",
      "Backup",
    ])
  })

  it("skips embed mode, where the URL reader cannot authenticate", async () => {
    configureApi({ mode: "embed" })
    refreshStaleExif({
      key: "a.jpg",
      etag: "e4",
      media: { w: 1, h: 1, exifStale: true },
    })
    await flush()
    expect(readExif).not.toHaveBeenCalled()
  })
})
