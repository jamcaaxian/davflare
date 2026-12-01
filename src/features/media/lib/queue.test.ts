import { afterEach, describe, expect, it, vi } from "vitest"

import { ApiError } from "@/lib/api"

import {
  enqueueLocalThumbnail,
  requestThumbnail,
  resetServerThumbnails,
} from "./queue"
import { getThumb, resetThumbStore } from "./thumb-store"

const api = vi.hoisted(() => ({
  generateThumbs: vi.fn(),
  thumbExists: vi.fn(),
}))
const pipeline = vi.hoisted(() => ({
  generateThumbnails: vi.fn(),
  storeThumbnails: vi.fn(),
}))
const recordServerThumbnail = vi.hoisted(() => vi.fn())

vi.mock("./api", () => ({ mediaApi: api }))
vi.mock("./exif-refresh", () => ({ recordServerThumbnail }))
vi.mock("./pipeline", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./pipeline")>()),
  ...pipeline,
}))

const dims = { width: 480, height: 320 }
const generated = {
  grid: {
    blob: new Blob(["g"], { type: "image/webp" }),
    width: 480,
    height: 320,
  },
  view: {
    blob: new Blob(["v"], { type: "image/webp" }),
    width: 1920,
    height: 1280,
  },
  entry: { etag: "e", w: 4000, h: 2667 },
}

async function settle(etag: string) {
  for (let i = 0; i < 50 && getThumb(etag).status === "pending"; i++)
    await new Promise((r) => setTimeout(r, 0))
  return getThumb(etag).status
}

let n = 0
function photo(name = "a.jpg", contentType = "image/jpeg") {
  return {
    key: `Trips/${name}`,
    etag: `etag${n++}abcdef`,
    contentType,
    size: 5_000_000,
  }
}

describe("thumbnail queue", () => {
  afterEach(() => {
    vi.clearAllMocks()
    resetThumbStore()
    resetServerThumbnails()
  })

  it("asks the server first, which replaces the HEAD probe", async () => {
    api.generateThumbs.mockResolvedValue({
      etag: "x",
      generated: true,
      grid: dims,
      view: dims,
      display: { width: 4000, height: 2667 },
    })
    const source = photo()
    requestThumbnail(source, { probe: true })
    expect(await settle(source.etag)).toBe("ready")
    expect(api.generateThumbs).toHaveBeenCalledWith(
      source.key,
      source.etag,
      expect.any(AbortSignal)
    )
    expect(api.thumbExists).not.toHaveBeenCalled()
    expect(pipeline.generateThumbnails).not.toHaveBeenCalled()
    expect(recordServerThumbnail).toHaveBeenCalledWith({
      key: source.key,
      etag: source.etag,
      display: { width: 4000, height: 2667 },
    })
  })

  it("records the photo index entry even when the thumbnails already existed (copies, other devices)", async () => {
    api.generateThumbs.mockResolvedValue({
      etag: "x",
      generated: false,
      grid: dims,
      view: dims,
      display: dims,
    })
    const source = photo()
    requestThumbnail(source, { probe: true })
    expect(await settle(source.etag)).toBe("ready")
    expect(recordServerThumbnail).toHaveBeenCalledWith({
      key: source.key,
      etag: source.etag,
      display: dims,
    })
  })

  it("builds in the browser, without probing, when the server says it will not", async () => {
    api.generateThumbs.mockRejectedValue(
      new ApiError(415, "unsupported_media", "no")
    )
    pipeline.generateThumbnails.mockResolvedValue(generated)
    const source = photo("scan.tif", "image/tiff")
    requestThumbnail(source, { probe: true })
    expect(await settle(source.etag)).toBe("ready")
    expect(api.thumbExists).not.toHaveBeenCalled()
    expect(pipeline.generateThumbnails).toHaveBeenCalledTimes(1)
    expect(pipeline.storeThumbnails).toHaveBeenCalledTimes(1)
  })

  it("stops asking the server for the session once it is unavailable (quota spent)", async () => {
    api.generateThumbs.mockRejectedValue(
      new ApiError(503, "thumbs_unavailable", "quota")
    )
    pipeline.generateThumbnails.mockResolvedValue(generated)
    const first = photo()
    requestThumbnail(first, { probe: true })
    expect(await settle(first.etag)).toBe("ready")
    api.thumbExists.mockResolvedValue(false)
    const second = photo()
    requestThumbnail(second, { probe: true })
    expect(await settle(second.etag)).toBe("ready")
    expect(api.generateThumbs).toHaveBeenCalledTimes(1)
    expect(api.thumbExists).toHaveBeenCalledTimes(1)
  })

  it("falls back to the probe when the server could not be reached", async () => {
    api.generateThumbs.mockRejectedValue(new ApiError(0, "network", "offline"))
    api.thumbExists.mockResolvedValue(true)
    const source = photo()
    requestThumbnail(source, { probe: true })
    expect(await settle(source.etag)).toBe("ready")
    expect(pipeline.generateThumbnails).not.toHaveBeenCalled()
  })

  it("keeps videos and just-uploaded files in the browser", async () => {
    api.thumbExists.mockResolvedValue(false)
    pipeline.generateThumbnails.mockResolvedValue(generated)
    const video = photo("clip.mp4", "video/mp4")
    requestThumbnail(video, { probe: true })
    expect(await settle(video.etag)).toBe("ready")
    const uploaded = { ...photo(), file: new Blob(["bytes"]) }
    enqueueLocalThumbnail(uploaded)
    expect(await settle(uploaded.etag)).toBe("ready")
    expect(api.generateThumbs).not.toHaveBeenCalled()
    expect(pipeline.generateThumbnails).toHaveBeenCalledTimes(2)
  })
})
