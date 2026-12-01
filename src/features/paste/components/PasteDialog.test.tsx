import { fireEvent, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { SHARE_TEXT_PREVIEW_MAX_BYTES } from "@shared/api"
import { afterEach, describe, expect, it, vi } from "vitest"

import { renderWithProviders, routeFetch } from "@/test/render-providers"

import { PasteDialog } from "./PasteDialog"

const shareReply = {
  json: {
    token: "t",
    key: "k",
    name: "n",
    expiresAt: null,
    createdAt: "",
    url: "https://davflare.test/share/t",
    extractCode: null,
    hasExtractCode: false,
    isDir: false,
  },
}

afterEach(() => vi.unstubAllGlobals())

function setText(value: string) {
  fireEvent.change(screen.getByRole("textbox", { name: "Text to share" }), {
    target: { value },
  })
}

describe("PasteDialog", () => {
  it("saves a new .txt without overwriting, then creates the share and shows the link", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      "PUT /webdav/Notes/hello.txt": { status: 201 },
      "POST /api/shares": shareReply,
    })
    renderWithProviders(
      <PasteDialog open onOpenChange={() => {}} folder="Notes" />
    )
    await user.clear(screen.getByLabelText("File name"))
    await user.type(screen.getByLabelText("File name"), "hello")
    setText("你好 world")
    await user.click(screen.getByRole("button", { name: /Create link/ }))

    expect(await screen.findByTestId("share-url")).toHaveTextContent(
      "https://davflare.test/share/t"
    )
    const put = api.find("PUT", "/webdav/Notes/hello.txt")[0]!
    expect(put.headers.get("If-None-Match")).toBe("*")
    expect(api.find("POST", "/api/shares")[0]!.body).toEqual({
      key: "Notes/hello.txt",
      expiresInHours: 168,
      extractCode: null,
    })
  })

  it("picks the next free name when the file already exists", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      "PUT /webdav/a.txt": { status: 412 },
      "PUT /webdav/a%20(2).txt": { status: 201 },
      "POST /api/shares": shareReply,
    })
    renderWithProviders(<PasteDialog open onOpenChange={() => {}} folder="" />)
    await user.clear(screen.getByLabelText("File name"))
    await user.type(screen.getByLabelText("File name"), "a.txt")
    setText("x")
    await user.click(screen.getByRole("button", { name: /Create link/ }))
    await screen.findByTestId("share-url")
    expect(api.find("POST", "/api/shares")[0]!.body).toMatchObject({
      key: "a (2).txt",
    })
  })

  it("limits the text by UTF-8 bytes, not characters", async () => {
    const user = userEvent.setup()
    const api = routeFetch({ "POST /api/shares": shareReply })
    renderWithProviders(<PasteDialog open onOpenChange={() => {}} folder="" />)
    // 174,763 CJK characters = 524,289 bytes: one byte over the limit while far below it in characters.
    setText("你".repeat(Math.floor(SHARE_TEXT_PREVIEW_MAX_BYTES / 3) + 1))
    expect(screen.getByText(/That's over 512 KB/)).toBeInTheDocument()
    expect(screen.getByTestId("paste-size")).toHaveTextContent(
      "512 KB of 512 KB"
    )
    await user.click(screen.getByRole("button", { name: /Create link/ }))
    expect(api.calls).toHaveLength(0)

    setText("你".repeat(Math.floor(SHARE_TEXT_PREVIEW_MAX_BYTES / 3)))
    expect(screen.queryByText(/That's over/)).toBeNull()
  })

  it("keeps the saved file and offers to retry when only the link fails", async () => {
    const user = userEvent.setup()
    let attempts = 0
    const api = routeFetch({
      "PUT /webdav/t.txt": { status: 201 },
      "POST /api/shares": () =>
        ++attempts === 1 ? { status: 500 } : shareReply,
    })
    renderWithProviders(<PasteDialog open onOpenChange={() => {}} folder="" />)
    await user.clear(screen.getByLabelText("File name"))
    await user.type(screen.getByLabelText("File name"), "t")
    setText("x")
    await user.click(screen.getByRole("button", { name: /Create link/ }))
    await user.click(
      await screen.findByRole("button", { name: /Try creating the link again/ })
    )
    await screen.findByTestId("share-url")
    expect(api.find("PUT", "/webdav/t.txt")).toHaveLength(1)
    expect(api.find("POST", "/api/shares")).toHaveLength(2)
  })

  it("requires some text and a valid code", async () => {
    const user = userEvent.setup()
    const api = routeFetch({})
    renderWithProviders(<PasteDialog open onOpenChange={() => {}} folder="" />)
    await user.click(screen.getByRole("button", { name: /Create link/ }))
    expect(await screen.findByText("Enter some text first")).toBeInTheDocument()
    await user.type(screen.getByLabelText("Extract code (optional)"), "ab")
    expect(screen.getByText("Use 4–32 characters")).toBeInTheDocument()
    expect(api.calls).toHaveLength(0)
  })
})
