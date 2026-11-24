import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ListItem, ShareSummary } from "@shared/api"
import { afterEach, describe, expect, it, vi } from "vitest"

import { renderWithProviders, routeFetch } from "@/test/render-providers"

import { ShareDialog } from "./ShareDialog"

const file: ListItem = {
  key: "Docs/plan.pdf",
  name: "plan.pdf",
  size: 10,
  isDir: false,
  uploaded: null,
  updated: null,
  etag: null,
}
const folder: ListItem = { ...file, key: "Docs", name: "Docs", isDir: true }

function summary(over: Partial<ShareSummary> = {}): ShareSummary {
  return {
    token: "tok1",
    key: "Docs/plan.pdf",
    name: "plan.pdf",
    expiresAt: null,
    createdAt: "2026-11-01T00:00:00Z",
    url: "https://davflare.test/share/tok1",
    extractCode: null,
    hasExtractCode: false,
    isDir: false,
    ...over,
  }
}

afterEach(() => vi.unstubAllGlobals())

describe("ShareDialog", () => {
  it("creates a link with the chosen expiry and a generated code, then shows link and code", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      "GET /api/shares": { json: [] },
      "POST /api/shares": (call) => ({
        json: summary({
          extractCode: (call.body as { extractCode: string }).extractCode,
          hasExtractCode: true,
          expiresAt: "2099-01-01T00:00:00Z",
        }),
      }),
    })
    renderWithProviders(
      <ShareDialog open onOpenChange={() => {}} target={file} />
    )

    await user.click(screen.getByRole("radio", { name: "1 hour" }))
    await user.click(screen.getByRole("button", { name: "Generate" }))
    const code = (screen.getByLabelText("Extract code") as HTMLInputElement)
      .value
    expect(code).toMatch(/^[A-Za-z2-9]{6}$/)
    await user.click(screen.getByRole("button", { name: "Create link" }))

    expect(await screen.findByTestId("share-url")).toHaveTextContent(
      "https://davflare.test/share/tok1"
    )
    expect(screen.getByTestId("share-code")).toHaveTextContent(code)
    expect(api.find("POST", "/api/shares")[0]!.body).toEqual({
      key: "Docs/plan.pdf",
      expiresInHours: 1,
      extractCode: code,
    })
  })

  it("sends a never-expiring link without a code by default choice 'Never'", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      "GET /api/shares": { json: [] },
      "POST /api/shares": { json: summary() },
    })
    renderWithProviders(
      <ShareDialog open onOpenChange={() => {}} target={file} />
    )
    await user.click(screen.getByRole("radio", { name: "Never" }))
    await user.click(screen.getByRole("button", { name: "Create link" }))
    await screen.findByTestId("share-url")
    expect(api.find("POST", "/api/shares")[0]!.body).toEqual({
      key: "Docs/plan.pdf",
      expiresInHours: null,
      extractCode: null,
    })
  })

  it("validates custom durations and short codes before calling the server", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      "GET /api/shares": { json: [] },
      "POST /api/shares": { json: summary() },
    })
    renderWithProviders(
      <ShareDialog open onOpenChange={() => {}} target={file} />
    )

    await user.click(screen.getByRole("radio", { name: "Custom" }))
    await user.click(screen.getByRole("button", { name: "Create link" }))
    expect(
      await screen.findByText("Enter a duration greater than 0")
    ).toBeInTheDocument()

    await user.type(screen.getByRole("spinbutton"), "36")
    await user.selectOptions(screen.getByRole("combobox"), "hours")
    await user.type(screen.getByLabelText("Extract code"), "abc")
    expect(screen.getByText("Use at least 4 characters")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Create link" }))
    expect(api.find("POST", "/api/shares")).toHaveLength(0)

    await user.type(screen.getByLabelText("Extract code"), "d")
    await user.click(screen.getByRole("button", { name: "Create link" }))
    await screen.findByTestId("share-url")
    expect(api.find("POST", "/api/shares")[0]!.body).toMatchObject({
      expiresInHours: 36,
      extractCode: "abcd",
    })
  })

  it("custom days convert to hours", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      "GET /api/shares": { json: [] },
      "POST /api/shares": { json: summary() },
    })
    renderWithProviders(
      <ShareDialog open onOpenChange={() => {}} target={file} />
    )
    await user.click(screen.getByRole("radio", { name: "Custom" }))
    await user.type(screen.getByRole("spinbutton"), "2")
    await user.selectOptions(screen.getByRole("combobox"), "hours")
    await user.selectOptions(screen.getByRole("combobox"), "days")
    await user.click(screen.getByRole("button", { name: "Create link" }))
    await screen.findByTestId("share-url")
    expect(api.find("POST", "/api/shares")[0]!.body).toMatchObject({
      expiresInHours: 48,
    })
  })

  it("tells the user a folder downloads as a zip", async () => {
    routeFetch({ "GET /api/shares": { json: [] } })
    renderWithProviders(
      <ShareDialog open onOpenChange={() => {}} target={folder} />
    )
    expect(screen.getByText(/download it as a zip/)).toBeInTheDocument()
  })

  it("lists existing links for the file and revokes one after confirming", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      "GET /api/shares": {
        json: [
          summary(),
          summary({ token: "other", key: "Docs/else.pdf", name: "else.pdf" }),
        ],
      },
      "DELETE /api/shares": { status: 204 },
    })
    renderWithProviders(
      <ShareDialog open onOpenChange={() => {}} target={file} />
    )
    expect(await screen.findByText("Never expires")).toBeInTheDocument()
    expect(screen.getByText("Existing links")).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Revoke" }))
    expect(api.find("DELETE", "/api/shares")).toHaveLength(0)
    expect(await screen.findByText("Revoke this link?")).toBeInTheDocument()
    const dialog = screen.getByRole("alertdialog")
    await user.click(within(dialog).getByRole("button", { name: "Revoke" }))
    await waitFor(() =>
      expect(api.find("DELETE", "/api/shares")).toHaveLength(1)
    )
    expect(api.find("DELETE", "/api/shares")[0]!.search.get("token")).toBe(
      "tok1"
    )
  })
})
