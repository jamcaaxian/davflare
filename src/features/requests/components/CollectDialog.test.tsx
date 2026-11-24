import { screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { CollectView } from "@shared/api"
import { afterEach, describe, expect, it, vi } from "vitest"

import { renderWithProviders, routeFetch } from "@/test/render-providers"

import { CollectDialog } from "./CollectDialog"

const created: CollectView = {
  token: "c1",
  url: "https://davflare.test/collect/c1",
  folder: "Inbox",
  name: "Inbox",
  note: "hi",
  createdAt: "2026-11-24T00:00:00Z",
  expiresAt: "2026-12-01T00:00:00Z",
  disabledAt: null,
  status: "active",
  limits: {
    maxFileBytes: 100 * 1024 ** 2,
    maxFiles: 200,
    maxTotalBytes: 2 * 1024 ** 3,
  },
  usage: { files: 0, bytes: 0 },
  pendingCount: 0,
}

afterEach(() => vi.unstubAllGlobals())

describe("CollectDialog", () => {
  it("creates a link with the default 7 days (168 h) and the note", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      "POST /api/collects": { status: 201, json: created },
    })
    renderWithProviders(
      <CollectDialog open onOpenChange={() => {}} folder="Inbox" />
    )
    expect(screen.getByText("Collect files into “Inbox”")).toBeInTheDocument()
    await user.type(screen.getByLabelText("Note"), "Event photos")
    await user.click(
      screen.getByRole("button", { name: "Create request link" })
    )
    expect(await screen.findByTestId("share-url")).toHaveTextContent(
      "https://davflare.test/collect/c1"
    )
    expect(api.find("POST", "/api/collects")[0]!.body).toEqual({
      folder: "Inbox",
      expiresInHours: 168,
      note: "Event photos",
    })
    expect(
      screen.getByText(/Up to 100 MB per file, 200 files and 2 GB/)
    ).toBeInTheDocument()
  })

  it("keeps custom hours within 168", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      "POST /api/collects": { status: 201, json: created },
    })
    renderWithProviders(
      <CollectDialog open onOpenChange={() => {}} folder="" />
    )
    await user.click(screen.getByRole("radio", { name: "Custom" }))
    await user.type(screen.getByRole("spinbutton"), "200")
    await user.click(
      screen.getByRole("button", { name: "Create request link" })
    )
    expect(
      await screen.findByText("Enter between 1 and 168 hours")
    ).toBeInTheDocument()
    expect(api.find("POST", "/api/collects")).toHaveLength(0)

    await user.clear(screen.getByRole("spinbutton"))
    await user.type(screen.getByRole("spinbutton"), "48")
    await user.click(
      screen.getByRole("button", { name: "Create request link" })
    )
    await screen.findByTestId("share-url")
    expect(api.find("POST", "/api/collects")[0]!.body).toEqual({
      folder: "",
      expiresInHours: 48,
    })
  })
})
