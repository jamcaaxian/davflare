import { act, render, screen } from "@testing-library/react"
import type { ListItem } from "@shared/api"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { resetThumbStore, setThumb } from "../lib/thumb-store"

vi.mock("../lib/queue", () => ({
  requestThumbnail: vi.fn(() => () => undefined),
  enqueueLocalThumbnail: vi.fn(),
}))

/** The shared test setup's observer never fires; this one reports every element as visible. */
class VisibleObserver {
  private readonly callback: IntersectionObserverCallback
  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback
  }
  observe(target: Element) {
    this.callback(
      [{ target, isIntersecting: true } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver
    )
  }
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return []
  }
}
// The setup defines it writable but not configurable, so assign instead of vi.stubGlobal.
window.IntersectionObserver =
  VisibleObserver as unknown as typeof IntersectionObserver

const { FileThumbnail } = await import("./FileThumbnail")
const { PhotoTile, aspectOf, formatDuration } = await import("./PhotoGrid")
const queue = await import("../lib/queue")

function item(overrides: Partial<ListItem> = {}): ListItem {
  return {
    key: "Photos/a.jpg",
    name: "a.jpg",
    size: 1000,
    isDir: false,
    uploaded: "2024-01-01T00:00:00.000Z",
    updated: "2024-01-01T00:00:00.000Z",
    etag: '"abcdef0123456789"',
    contentType: "image/jpeg",
    ...overrides,
  }
}

describe("FileThumbnail", () => {
  beforeEach(() => resetThumbStore())
  afterEach(() => vi.mocked(queue.requestThumbnail).mockClear())

  it("loads the v2 thumbnail directly when the index knows the photo", () => {
    const { container } = render(
      <FileThumbnail
        item={item({ media: { w: 4, h: 3 } })}
        size="grid"
        fallback={<span>icon</span>}
      />
    )
    const img = container.querySelector("img:not([aria-hidden])")
    expect(img?.getAttribute("src")).toBe("/api/thumbs/abcdef0123456789/grid")
    expect(queue.requestThumbnail).not.toHaveBeenCalled()
  })

  it("shows the fallback and asks the queue when the thumbnail may not exist", () => {
    render(
      <FileThumbnail item={item()} size="grid" fallback={<span>icon</span>} />
    )
    expect(screen.getByText("icon")).toBeInTheDocument()
    expect(queue.requestThumbnail).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "Photos/a.jpg",
        etag: "abcdef0123456789",
      }),
      { probe: true }
    )
  })

  it("uses the v1 thumbnail as a blurred placeholder and swaps in v2 when ready", () => {
    const { container } = render(
      <FileThumbnail
        item={item({ thumbnail: "a".repeat(40) })}
        size="view"
        fallback={<span>icon</span>}
      />
    )
    expect(
      container.querySelector("img[aria-hidden]")?.getAttribute("src")
    ).toContain("thumbnails/")
    act(() => setThumb("abcdef0123456789", { status: "ready" }))
    expect(
      container.querySelector("img:not([aria-hidden])")?.getAttribute("src")
    ).toBe("/api/thumbs/abcdef0123456789/view")
  })

  it("never asks for folders or documents", () => {
    render(
      <FileThumbnail
        item={item({
          name: "a.pdf",
          key: "a.pdf",
          contentType: "application/pdf",
        })}
        size="grid"
        fallback={<span>pdf</span>}
      />
    )
    render(
      <FileThumbnail
        item={item({ isDir: true, etag: null })}
        size="grid"
        fallback={<span>dir</span>}
      />
    )
    expect(queue.requestThumbnail).not.toHaveBeenCalled()
  })
})

describe("PhotoTile", () => {
  it("labels videos with their duration and reflects selection", () => {
    render(
      <PhotoTile
        item={item({
          name: "clip.mov",
          key: "clip.mov",
          contentType: "video/quicktime",
          media: { w: 16, h: 9, durationMs: 83_000 },
        })}
        width={200}
        height={120}
        selected
      />
    )
    const tile = screen.getByRole("button", { name: "clip.mov" })
    expect(tile).toHaveAttribute("aria-pressed", "true")
    expect(tile).toHaveTextContent("1:23")
  })

  it("derives aspect ratios and durations", () => {
    expect(aspectOf(item({ media: { w: 3000, h: 2000 } }))).toBe(1.5)
    expect(aspectOf(item())).toBeCloseTo(4 / 3)
    expect(
      aspectOf(
        item({ name: "a.zip", key: "a.zip", contentType: "application/zip" })
      )
    ).toBe(1)
    expect(formatDuration(3_725_000)).toBe("1:02:05")
  })
})

describe("FileThumbnail request loop (regression)", () => {
  afterEach(() => {
    vi.mocked(queue.requestThumbnail).mockImplementation(() => () => undefined)
    resetThumbStore()
  })

  it("requests a queued thumbnail once although requesting changes its status", async () => {
    const request = vi.mocked(queue.requestThumbnail)
    request.mockClear()
    // Mirror the real queue: requesting marks the job pending; releasing a job that has not
    // started yet puts it back to unknown. The guard keeps a regression from hanging the suite.
    request.mockImplementation((source) => {
      if (request.mock.calls.length > 20) return () => undefined
      setThumb(source.etag, { status: "pending" })
      return () => setThumb(source.etag, { status: "unknown" })
    })
    render(
      <FileThumbnail item={item()} size="grid" fallback={<span>icon</span>} />
    )
    await act(async () => {})
    expect(request).toHaveBeenCalledTimes(1)
  })
})
