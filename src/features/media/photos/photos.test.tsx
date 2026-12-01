import * as React from "react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen } from "@testing-library/react"
import type { ListItem } from "@shared/api"
import { beforeEach, describe, expect, it, vi } from "vitest"

import "@/app/i18n"
import { I18nProvider } from "@/lib/i18n"

vi.mock("@/hooks/use-element-size", () => ({
  useElementSize: () => [() => undefined, { width: 1000, height: 800 }],
}))
vi.mock("../lib/queue", () => ({
  requestThumbnail: vi.fn(() => () => undefined),
  enqueueLocalThumbnail: vi.fn(),
}))
vi.mock("../index", () => ({ openPreview: vi.fn() }))

const { Timeline } = await import("./Timeline")
const media = await import("../index")

function photo(name: string, taken: string): ListItem {
  return {
    key: `Photos/${name}`,
    name,
    size: 1000,
    isDir: false,
    uploaded: "2026-01-01T00:00:00Z",
    updated: "2026-01-01T00:00:00Z",
    etag: `"etag-${name.replace(/\W/g, "")}0000"`,
    contentType: "image/jpeg",
    media: { w: 3000, h: 2000, taken },
  }
}

const ITEMS = [
  photo("kyoto-1.jpg", "2026-11-03T09:00:00"),
  photo("kyoto-2.jpg", "2026-11-03T18:00:00"),
  photo("iceland.jpg", "2026-10-12T13:00:00"),
  photo("desert.jpg", "2025-12-28T07:30:00"),
]

function scroller(): HTMLElement {
  const element = document.createElement("div")
  element.getBoundingClientRect = () => ({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 1000,
    bottom: 800,
    width: 1000,
    height: 800,
    toJSON() {},
  })
  Object.defineProperty(element, "clientHeight", { value: 800 })
  document.body.append(element)
  return element
}

function renderTimeline(
  props: Partial<React.ComponentProps<typeof Timeline>> = {}
) {
  const onSelectedChange = vi.fn()
  const client = new QueryClient()
  render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <Timeline
          items={ITEMS}
          scroller={scroller()}
          selected={new Set()}
          selecting={false}
          onSelectedChange={onSelectedChange}
          {...props}
        />
      </I18nProvider>
    </QueryClientProvider>
  )
  return onSelectedChange
}

describe("Timeline", () => {
  beforeEach(() => vi.mocked(media.openPreview).mockClear())

  it("renders months and days newest first", () => {
    renderTimeline()
    const months = screen
      .getAllByRole("heading", { level: 2 })
      .map((h) => h.textContent)
    expect(months).toEqual(["November 2026", "October 2026", "December 2025"])
    expect(
      screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)
    ).toContain("Tue, November 3")
    expect(
      screen
        .getAllByRole("button", { name: /\.jpg$/ })
        .map((tile) => tile.getAttribute("aria-label"))
    ).toEqual(["kyoto-2.jpg", "kyoto-1.jpg", "iceland.jpg", "desert.jpg"])
  })

  it("opens the lightbox with the whole timeline in display order", () => {
    renderTimeline()
    fireEvent.click(screen.getByRole("button", { name: "iceland.jpg" }))
    const request = vi.mocked(media.openPreview).mock.calls[0]![0]
    expect(request.item.name).toBe("iceland.jpg")
    expect(request.items?.map((item) => item.name)).toEqual([
      "kyoto-2.jpg",
      "kyoto-1.jpg",
      "iceland.jpg",
      "desert.jpg",
    ])
    expect(request.folder).toBe("Photos")
  })

  it("selects instead of opening while selecting, and a whole day at once", () => {
    const onSelectedChange = renderTimeline({ selecting: true })
    fireEvent.click(screen.getByRole("button", { name: "desert.jpg" }))
    expect(media.openPreview).not.toHaveBeenCalled()
    expect([...onSelectedChange.mock.calls[0]![0]]).toEqual([
      "Photos/desert.jpg",
    ])
    fireEvent.click(
      screen.getAllByRole("checkbox", { name: "Select this day" })[0]!
    )
    expect([...onSelectedChange.mock.calls[1]![0]].sort()).toEqual([
      "Photos/kyoto-1.jpg",
      "Photos/kyoto-2.jpg",
    ])
  })

  it("selects a range with Shift", () => {
    const onSelectedChange = renderTimeline({
      selected: new Set(["Photos/kyoto-2.jpg"]),
    })
    fireEvent.click(screen.getByRole("button", { name: "kyoto-2.jpg" }), {
      metaKey: true,
    })
    fireEvent.click(screen.getByRole("button", { name: "desert.jpg" }), {
      shiftKey: true,
    })
    expect([...onSelectedChange.mock.calls[1]![0]].sort()).toEqual([
      "Photos/desert.jpg",
      "Photos/iceland.jpg",
      "Photos/kyoto-1.jpg",
      "Photos/kyoto-2.jpg",
    ])
  })
})
