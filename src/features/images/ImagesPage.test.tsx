import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { HostedImage } from "@shared/api"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { renderWithProviders, routeFetch } from "@/test/render-providers"

import { ImagesPage } from "./ImagesPage"

vi.mock("@/components/page-chrome", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/page-chrome")>()),
  PageBreadcrumb: () => null,
}))

const ID_A = "a".repeat(32)
const ID_B = "b".repeat(32)
function image(id: string, name: string, url: string | null): HostedImage {
  return {
    id,
    name,
    size: 2048,
    uploaded: "2026-11-24T00:00:00Z",
    contentType: "image/png",
    url,
    markdown: url ? `![](${url})` : "",
  }
}

class FakeXhr {
  static instances: FakeXhr[] = []
  method = ""
  url = ""
  headers: Record<string, string> = {}
  body: unknown = null
  status = 0
  responseText = ""
  withCredentials = false
  upload: {
    onprogress:
      | ((event: {
          lengthComputable: boolean
          loaded: number
          total: number
        }) => void)
      | null
  } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  constructor() {
    FakeXhr.instances.push(this)
  }
  open(method: string, url: string) {
    this.method = method
    this.url = url
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name.toLowerCase()] = value
  }
  send(body: unknown) {
    this.body = body
  }
  abort() {
    this.onabort?.()
  }
  respond(status: number, body: unknown) {
    this.status = status
    this.responseText = typeof body === "string" ? body : JSON.stringify(body)
    this.onload?.()
  }
}

beforeEach(() => {
  FakeXhr.instances = []
  vi.stubGlobal("XMLHttpRequest", FakeXhr)
})
afterEach(() => vi.unstubAllGlobals())

describe("ImagesPage", () => {
  it("guides setup while SITES_HOST is missing: previews work, copying is off", async () => {
    routeFetch({
      "GET /api/images": {
        json: { sitesHost: null, images: [image(ID_A, "cat.png", null)] },
      },
    })
    renderWithProviders(<ImagesPage />)
    expect(
      await screen.findByText("No public domain configured yet")
    ).toBeInTheDocument()
    const tile = await screen.findByTestId("image-tile")
    expect(within(tile).getByRole("img")).toHaveAttribute(
      "src",
      `/api/images/${ID_A}/raw`
    )
    expect(within(tile).queryByRole("button", { name: "Copy URL" })).toBeNull()
    expect(
      within(tile).getByRole("button", { name: "Delete image" })
    ).toBeInTheDocument()
  })

  it("copies the URL, Markdown and HTML of an image", async () => {
    const user = userEvent.setup()
    routeFetch({
      "GET /api/images": {
        json: {
          sitesHost: "img.test",
          images: [image(ID_A, "cat.png", `https://img.test/i/${ID_A}`)],
        },
      },
    })
    renderWithProviders(<ImagesPage />)
    expect(screen.queryByText("No public domain configured yet")).toBeNull()
    const tile = await screen.findByTestId("image-tile")
    // userEvent installs its own clipboard, so read back what was written through it.
    await user.click(within(tile).getByRole("button", { name: "Copy URL" }))
    expect(await navigator.clipboard.readText()).toBe(
      `https://img.test/i/${ID_A}`
    )
    await user.click(
      within(tile).getByRole("button", { name: "Copy Markdown" })
    )
    expect(await navigator.clipboard.readText()).toBe(
      `![cat.png](https://img.test/i/${ID_A})`
    )
    await user.click(within(tile).getByRole("button", { name: "Copy HTML" }))
    expect(await navigator.clipboard.readText()).toBe(
      `<img src="https://img.test/i/${ID_A}" alt="cat.png">`
    )
  })

  it("deletes only after confirmation", async () => {
    const user = userEvent.setup()
    const list = [
      image(ID_A, "cat.png", `https://img.test/i/${ID_A}`),
      image(ID_B, "dog.png", `https://img.test/i/${ID_B}`),
    ]
    const api = routeFetch({
      "GET /api/images": () => ({
        json: { sitesHost: "img.test", images: list },
      }),
      "DELETE /api/images": (call) => ({
        json: { id: call.search.get("id"), deleted: true },
      }),
    })
    renderWithProviders(<ImagesPage />)
    const tiles = await screen.findAllByTestId("image-tile")
    await user.click(
      within(tiles[0]!).getByRole("button", { name: "Delete image" })
    )
    expect(api.find("DELETE", "/api/images")).toHaveLength(0)
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Delete",
      })
    )
    await waitFor(() =>
      expect(api.find("DELETE", "/api/images")).toHaveLength(1)
    )
    expect(api.find("DELETE", "/api/images")[0]!.search.get("id")).toBe(ID_A)
    await waitFor(() =>
      expect(screen.getAllByTestId("image-tile")).toHaveLength(1)
    )
  })

  it("uploads dropped files with progress, skips non-images, and adds the result to the gallery", async () => {
    routeFetch({
      "GET /api/images": { json: { sitesHost: "img.test", images: [] } },
    })
    const { container } = renderWithProviders(<ImagesPage />)
    await screen.findByText("Drop images here, or click to choose")

    const png = new File([new Uint8Array(10)], "new photo.png", {
      type: "image/png",
    })
    const pdf = new File([new Uint8Array(10)], "doc.pdf", {
      type: "application/pdf",
    })
    fireEvent.drop(container.firstElementChild!, {
      dataTransfer: { files: [png, pdf], types: ["Files"] },
    })

    const row = await screen.findByTestId("upload-row")
    expect(screen.getAllByTestId("upload-row")).toHaveLength(1)
    const xhr = FakeXhr.instances[0]!
    expect(xhr.method).toBe("POST")
    expect(xhr.url).toBe("/api/images")
    expect(xhr.headers["x-file-name"]).toBe(encodeURIComponent("new photo.png"))
    expect(xhr.headers["content-type"]).toBe("image/png")

    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 5, total: 10 })
    await waitFor(() =>
      expect(within(row).getByRole("progressbar")).toHaveAttribute(
        "aria-valuenow",
        "50"
      )
    )

    xhr.respond(201, image(ID_B, "new photo.png", `https://img.test/i/${ID_B}`))
    await waitFor(() => expect(screen.queryByTestId("upload-row")).toBeNull())
    expect(await screen.findByTestId("image-tile")).toBeInTheDocument()
  })

  it("offers retry when an upload fails", async () => {
    const user = userEvent.setup()
    routeFetch({
      "GET /api/images": { json: { sitesHost: "img.test", images: [] } },
    })
    renderWithProviders(<ImagesPage />)
    await screen.findByText("Drop images here, or click to choose")
    const input = screen.getByTestId("image-input")
    await user.upload(
      input,
      new File([new Uint8Array(4)], "a.png", { type: "image/png" })
    )
    FakeXhr.instances[0]!.respond(413, "图片超过 20MB 上限")
    expect(await screen.findByText("Upload failed")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Retry" }))
    expect(FakeXhr.instances).toHaveLength(2)
  })

  it("explains when the feature flag is off", async () => {
    routeFetch({ "GET /api/images": { status: 404 } })
    renderWithProviders(<ImagesPage />)
    expect(await screen.findByText("The image host is off")).toBeInTheDocument()
  })
})
