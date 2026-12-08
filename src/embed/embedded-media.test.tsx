import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { renderHook, waitFor } from "@testing-library/react"

import { hydrateEmbeddedImages } from "@/features/media/lightbox/embedded-images"
import { useMediaSrc, useStreamSrc } from "@/features/media/lib/hooks"
import { configureApi } from "@/lib/api/client"
import { appOrigin, downloadUrl, fileUrl } from "@/lib/paths"

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockImplementation(
    async () => new Response(new Blob(["x"], { type: "image/png" }))
  )
  vi.stubGlobal("fetch", fetchMock)
  URL.createObjectURL = vi.fn(() => "blob:test")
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

describe("embed media", () => {
  it("builds absolute URLs on the instance", () => {
    expect(fileUrl("a b/c.png")).toBe(
      "https://drive.example.com/webdav/a%20b/c.png"
    )
    expect(downloadUrl("a.png")).toBe(
      "https://drive.example.com/api/download?path=a.png"
    )
    expect(appOrigin()).toBe("https://drive.example.com")
  })

  it("uses the page origin in web mode", () => {
    configureApi({ mode: "web", baseUrl: "", headers: () => ({}) })
    expect(appOrigin()).toBe(window.location.origin)
  })

  it("useMediaSrc fetches with Authorization and returns a blob URL", async () => {
    const { result } = renderHook(() => useMediaSrc(fileUrl("a.png")))
    expect(result.current).toBeNull()
    await waitFor(() => expect(result.current).toBe("blob:test"))
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe("https://drive.example.com/webdav/a.png")
    expect(init?.credentials).toBe("omit")
    expect(init?.headers).toEqual({ Authorization: "Basic abc" })
  })

  it("swaps drive images in rendered Markdown for authorised blobs", async () => {
    const root = document.createElement("div")
    root.innerHTML =
      '<img src="https://drive.example.com/webdav/doc/pic.png"><img src="https://elsewhere.example.com/x.png">'
    const cleanup = hydrateEmbeddedImages(root)
    await waitFor(() =>
      expect(root.querySelectorAll("img")[0]!.getAttribute("src")).toBe(
        "blob:test"
      )
    )
    expect(root.querySelectorAll("img")[1]!.getAttribute("src")).toBe(
      "https://elsewhere.example.com/x.png"
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
    cleanup?.()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test")
  })

  it("does nothing in web mode", () => {
    configureApi({ mode: "web", baseUrl: "", headers: () => ({}) })
    expect(hydrateEmbeddedImages(document.createElement("div"))).toBeUndefined()
  })

  it("useStreamSrc plays from a signed link, asked once per file", async () => {
    const link = {
      url: "/webdav/clip.mp4?exp=1&sig=ab",
      expiresAt: new Date(Date.now() + 90 * 60_000).toISOString(),
    }
    fetchMock.mockImplementation(async () => Response.json(link))
    const first = renderHook(() => useStreamSrc("clip.mp4"))
    expect(first.result.current).toBeNull()
    await waitFor(() =>
      expect(first.result.current).toBe(
        "https://drive.example.com/webdav/clip.mp4?exp=1&sig=ab"
      )
    )
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe("https://drive.example.com/api/file-link?path=clip.mp4")
    expect(init?.credentials).toBe("omit")
    expect(new Headers(init?.headers).get("Authorization")).toBe("Basic abc")

    // The lightbox reopening the same file reuses the link at once.
    const again = renderHook(() => useStreamSrc("clip.mp4"))
    expect(again.result.current).toBe(
      "https://drive.example.com/webdav/clip.mp4?exp=1&sig=ab"
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })

  it("useStreamSrc falls back to the whole file on an instance without links", async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).includes("/api/file-link")
        ? new Response("Not Found", { status: 404 })
        : new Response(new Blob(["x"], { type: "application/pdf" }))
    )
    const { result } = renderHook(() => useStreamSrc("old/doc.pdf"))
    await waitFor(() => expect(result.current).toBe("blob:test"))
    expect(String(fetchMock.mock.calls[1]![0])).toBe(
      "https://drive.example.com/webdav/old/doc.pdf"
    )
  })

  it("useStreamSrc is the plain file URL in web mode", () => {
    configureApi({ mode: "web", baseUrl: "", headers: () => ({}) })
    const { result } = renderHook(() => useStreamSrc("a b.mp4"))
    expect(result.current).toBe("/webdav/a%20b.mp4")
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
