import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { renderHook, waitFor } from "@testing-library/react"

import { hydrateEmbeddedImages } from "@/features/media/lightbox/embedded-images"
import { useMediaSrc } from "@/features/media/lib/hooks"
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
})
