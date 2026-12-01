import * as React from "react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { ListItem } from "@shared/api"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import "@/app/i18n"
import { I18nProvider } from "@/lib/i18n"

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useRouterState: () => "/files/Photos",
}))
vi.mock("@/hooks/use-element-size", () => ({
  useElementSize: () => [() => undefined, { width: 1200, height: 800 }],
}))
vi.mock("motion/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("motion/react")>()),
  useReducedMotion: () => true,
}))
vi.mock("../lib/queue", () => ({
  requestThumbnail: vi.fn(() => () => undefined),
  enqueueLocalThumbnail: vi.fn(),
}))
vi.mock("../lib/exif", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/exif")>()),
  readExif: vi.fn(async () => ({
    Make: "FUJIFILM",
    Model: "X100VI",
    LensModel: "Fujinon 23mm F2",
    FNumber: 2.8,
    ExposureTime: 0.004,
    ISO: 400,
    FocalLength: 23,
    DateTimeOriginal: "2026:11:24 06:42:10",
    latitude: 34.967146,
    longitude: 135.772695,
  })),
}))

const { default: Lightbox } = await import("./Lightbox")
const { TextSlide } = await import("./TextSlide")

function file(
  name: string,
  contentType: string,
  extra: Partial<ListItem> = {}
): ListItem {
  return {
    key: `Photos/${name}`,
    name,
    size: 4 * 1024 * 1024,
    isDir: false,
    uploaded: "2026-11-20T10:00:00Z",
    updated: "2026-11-20T10:00:00Z",
    etag: `"etag-${name.replace(/\W/g, "")}0000"`,
    contentType,
    ...extra,
  }
}

function wrap(node: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider>{node}</I18nProvider>
    </QueryClientProvider>
  )
}

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockImplementation(
    async () =>
      new Response(new Uint8Array(64), {
        status: 206,
        headers: { ETag: '"v1"' },
      })
  )
  vi.stubGlobal("fetch", fetchMock)
  window.history.replaceState(null, "")
})
afterEach(() => vi.unstubAllGlobals())

describe("Lightbox", () => {
  const photo = file("a.jpg", "image/jpeg", {
    media: { w: 4000, h: 3000, taken: "2026-11-24T06:42:10" },
  })
  const second = file("b.jpg", "image/jpeg", { media: { w: 3000, h: 4000 } })
  const audio = file("song.wav", "audio/wav")
  const items = [photo, second, audio]

  function open(onClose = vi.fn()) {
    wrap(
      <Lightbox
        request={{ item: photo, items, folder: "Photos" }}
        open
        onClose={onClose}
        onExited={vi.fn()}
      />
    )
    return onClose
  }

  it("opens on the requested item with its siblings", async () => {
    open()
    const dialog = screen.getByRole("dialog", { name: "a.jpg" })
    expect(dialog).toHaveAttribute("aria-modal", "true")
    expect(screen.getByText("1 of 3 · a.jpg")).toBeInTheDocument()
    await waitFor(() => expect(dialog).toHaveAttribute("data-phase", "open"))
    // The grid thumbnail shows at once, the view rendition loads over it.
    const sources = [...dialog.querySelectorAll("img")].map((img) =>
      img.getAttribute("src")
    )
    expect(sources).toContain("/api/thumbs/etag-ajpg0000/grid")
    expect(sources).toContain("/api/thumbs/etag-ajpg0000/view")
  })

  it("moves with the arrow keys and stops at the ends", () => {
    open()
    fireEvent.keyDown(window, { key: "ArrowLeft" })
    expect(screen.getByRole("dialog")).toHaveAccessibleName("a.jpg")
    fireEvent.keyDown(window, { key: "ArrowRight" })
    expect(screen.getByRole("dialog")).toHaveAccessibleName("b.jpg")
    fireEvent.keyDown(window, { key: "End" })
    expect(screen.getByRole("dialog")).toHaveAccessibleName("song.wav")
    // The audio player takes over the stage.
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument()
    fireEvent.keyDown(window, { key: "ArrowRight" })
    expect(screen.getByRole("dialog")).toHaveAccessibleName("song.wav")
  })

  it("shows EXIF details from the file header with i", async () => {
    open()
    fireEvent.keyDown(window, { key: "i" })
    expect(await screen.findByText("FUJIFILM X100VI")).toBeInTheDocument()
    expect(screen.getByText("ƒ/2.8")).toBeInTheDocument()
    expect(screen.getByText("1/250 s")).toBeInTheDocument()
    expect(screen.getByText("34.9671° N, 135.7727° E")).toBeInTheDocument()
    // The header came from one Range request.
    const [url, init] = fetchMock.mock.calls.find(([input]) =>
      String(input).startsWith("/webdav/")
    )!
    expect(String(url)).toBe("/webdav/Photos/a.jpg")
    expect(new Headers(init?.headers).get("Range")).toBe("bytes=0-262143")
    fireEvent.keyDown(window, { key: "i" })
    // The panel slides (fades, under reduced motion) away.
    await waitFor(() =>
      expect(screen.queryByText("FUJIFILM X100VI")).not.toBeInTheDocument()
    )
  })

  it("closes with Escape through its own history entry", async () => {
    const onClose = open()
    expect(window.history.state?.davflareLightbox).toBeTypeOf("number")
    fireEvent.keyDown(window, { key: "Escape" })
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  it("keeps keys away from the page behind", () => {
    const behind = vi.fn()
    window.addEventListener("keydown", behind)
    open()
    fireEvent.keyDown(window, { key: "ArrowRight" })
    expect(behind).not.toHaveBeenCalled()
    window.removeEventListener("keydown", behind)
  })
})

describe("TextSlide", () => {
  const source = file("deploy.ts", "video/mp2t", { size: 120 })
  const events = {
    onSwipeProgress: vi.fn(),
    onSwipe: vi.fn(),
    onDismissProgress: vi.fn(),
    onDismiss: vi.fn(),
    onSwipeUp: vi.fn(),
    onTap: vi.fn(),
    onZoomChange: vi.fn(),
    onZoomLevel: vi.fn(),
  }

  function slide() {
    return wrap(
      <TextSlide
        item={source}
        current
        stage={{ width: 1200, height: 800 }}
        insets={{ top: 60, bottom: 80 }}
        reducedMotion
        concealed={false}
        events={events}
        handleRef={() => undefined}
      />
    )
  }

  it("highlights code and saves edits with If-Match", async () => {
    fetchMock.mockImplementation(async (_input, init) =>
      init?.method === "PUT"
        ? new Response(null, { status: 204, headers: { ETag: '"v2"' } })
        : new Response("export const answer = 42 // the answer\n", {
            status: 200,
            headers: { ETag: '"v1"' },
          })
    )
    slide()
    expect(await screen.findByText("export")).toHaveClass("text-kind-code")
    expect(screen.getByText("42")).toHaveClass("text-kind-slides")
    fireEvent.click(screen.getByRole("button", { name: "Edit" }))
    const editor = screen.getByRole("textbox", {
      name: "Contents of deploy.ts",
    })
    fireEvent.change(editor, {
      target: { value: "export const answer = 43\n" },
    })
    expect(screen.getByText("Unsaved")).toBeInTheDocument()
    fireEvent.keyDown(editor, { key: "s", metaKey: true })
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([, init]) => init?.method === "PUT")
      ).toBe(true)
    )
    const [url, init] = fetchMock.mock.calls.find(
      ([, init]) => init?.method === "PUT"
    )!
    expect(String(url)).toBe("/webdav/Photos/deploy.ts")
    expect(new Headers(init!.headers).get("If-Match")).toBe('"v1"')
    expect(await (init!.body as Blob).text()).toBe("export const answer = 43\n")
    await waitFor(() =>
      expect(screen.queryByText("Unsaved")).not.toBeInTheDocument()
    )
  })

  it("asks before overwriting a file that changed elsewhere", async () => {
    fetchMock.mockImplementation(async (_input, init) =>
      init?.method === "PUT"
        ? new Response("Precondition Failed", { status: 412 })
        : new Response("hello\n", { status: 200, headers: { ETag: '"v1"' } })
    )
    slide()
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }))
    const editor = screen.getByRole("textbox", {
      name: "Contents of deploy.ts",
    })
    fireEvent.change(editor, { target: { value: "hello world\n" } })
    await act(async () => {
      fireEvent.keyDown(editor, { key: "s", ctrlKey: true })
    })
    expect(
      await screen.findByText("This file changed somewhere else")
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Overwrite" })
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument()
  })
})
