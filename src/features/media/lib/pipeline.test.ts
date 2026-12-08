import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { configureApi } from "@/lib/api/client"

const capture = vi.hoisted(() => vi.fn())
vi.mock("./video-poster", () => ({ captureVideoFrame: capture }))
vi.mock("./render", () => ({
  renderThumbs: vi.fn(async () => ({
    grid: { blob: new Blob(["g"]), width: 1, height: 1 },
    view: { blob: new Blob(["v"]), width: 1, height: 1 },
  })),
}))

import { generateThumbnails } from "./pipeline"

const fetchMock = vi.fn<typeof fetch>()
const frame = { blob: new Blob(["f"]), width: 640, height: 360 }

beforeEach(() => {
  fetchMock.mockReset()
  capture.mockReset()
  capture.mockResolvedValue(frame)
  vi.stubGlobal("fetch", fetchMock)
  URL.createObjectURL = vi.fn(() => "blob:video")
  URL.revokeObjectURL = vi.fn()
  configureApi({
    mode: "embed",
    baseUrl: "https://drive.example.com",
    headers: () => ({ Authorization: "Basic abc" }),
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  configureApi({ mode: "web", baseUrl: "", headers: () => ({}) })
})

describe("embedded video thumbnails", () => {
  it("take their frame through a signed link instead of downloading the video", async () => {
    fetchMock.mockImplementation(async () =>
      Response.json({
        url: "/webdav/movie.mp4?exp=1&sig=ab",
        expiresAt: new Date(Date.now() + 90 * 60_000).toISOString(),
      })
    )
    const result = await generateThumbnails({
      key: "movie.mp4",
      etag: "e1",
      contentType: "video/mp4",
      size: 4 * 1024 ** 3,
    })
    expect(result.entry).toMatchObject({ w: 640, h: 360 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      "https://drive.example.com/api/file-link?path=movie.mp4"
    )
    expect(capture).toHaveBeenCalledWith(
      "https://drive.example.com/webdav/movie.mp4?exp=1&sig=ab",
      undefined,
      "anonymous"
    )
  })

  it("download the video whole from an instance without links", async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).includes("/api/file-link")
        ? new Response("Not Found", { status: 404 })
        : new Response(new Blob(["x"], { type: "video/mp4" }))
    )
    await generateThumbnails({
      key: "old.mp4",
      etag: "e2",
      contentType: "video/mp4",
      size: 10,
    })
    expect(String(fetchMock.mock.calls[1]![0])).toBe(
      "https://drive.example.com/webdav/old.mp4"
    )
    expect(capture).toHaveBeenCalledWith(
      "blob:video",
      undefined,
      "use-credentials"
    )
  })
})
