import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { CollectView } from "@shared/api"
import { afterEach, describe, expect, it, vi } from "vitest"

import { renderWithProviders, routeFetch } from "@/test/render-providers"

import { RequestsPage } from "./RequestsPage"

vi.mock("@/components/page-chrome", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/page-chrome")>()),
  PageBreadcrumb: () => null,
}))

const DAY = 86_400_000
function view(token: string, over: Partial<CollectView> = {}): CollectView {
  return {
    token,
    url: `https://davflare.test/collect/${token}`,
    folder: `Inbox/${token}`,
    name: token,
    note: `note ${token}`,
    createdAt: "2026-11-20T00:00:00Z",
    expiresAt: new Date(Date.now() + 2 * DAY).toISOString(),
    disabledAt: null,
    status: "active",
    limits: { maxFileBytes: 1000, maxFiles: 200, maxTotalBytes: 2 * 1024 ** 3 },
    usage: { files: 50, bytes: 1024 ** 3 },
    pendingCount: 0,
    ...over,
  }
}
const data = [
  view("alpha"),
  view("beta", { status: "expired", expiresAt: "2026-11-21T00:00:00Z" }),
  view("gamma", { status: "disabled", disabledAt: "2026-11-22T00:00:00Z" }),
]

afterEach(() => vi.unstubAllGlobals())

describe("RequestsPage", () => {
  it("shows status, file count and capacity bars", async () => {
    routeFetch({ "GET /api/collects": { json: data } })
    renderWithProviders(<RequestsPage />)
    const cards = await screen.findAllByTestId("request-card")
    expect(cards.map((card) => card.getAttribute("data-status"))).toEqual([
      "active",
      "expired",
      "disabled",
    ])
    expect(within(cards[0]!).getByText("Active")).toBeInTheDocument()
    expect(within(cards[1]!).getByText("Expired")).toBeInTheDocument()
    expect(within(cards[2]!).getByText("Disabled")).toBeInTheDocument()
    const bars = within(cards[0]!).getAllByRole("progressbar")
    expect(bars.map((bar) => bar.getAttribute("aria-valuenow"))).toEqual([
      "25",
      "50",
    ])
    expect(within(cards[0]!).getByText("50 of 200")).toBeInTheDocument()
    expect(within(cards[0]!).getByText("1 GB of 2 GB")).toBeInTheDocument()
  })

  it("offers disable only for active links, and asks first (one way)", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      "GET /api/collects": { json: data },
      "PATCH /api/collects": (call) => ({
        json: view(call.search.get("token")!, { status: "disabled" }),
      }),
    })
    renderWithProviders(<RequestsPage />)
    const cards = await screen.findAllByTestId("request-card")
    expect(
      within(cards[1]!).queryByRole("button", { name: "Disable" })
    ).toBeNull()

    await user.click(within(cards[0]!).getByRole("button", { name: "Disable" }))
    expect(api.find("PATCH", "/api/collects")).toHaveLength(0)
    expect(await screen.findByText(/can't be undone/)).toBeInTheDocument()
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Disable",
      })
    )
    await waitFor(() =>
      expect(api.find("PATCH", "/api/collects")).toHaveLength(1)
    )
    expect(api.find("PATCH", "/api/collects")[0]!.search.get("token")).toBe(
      "alpha"
    )
    expect(api.find("PATCH", "/api/collects")[0]!.body).toEqual({
      disabled: true,
    })
    await waitFor(() =>
      expect(screen.getAllByTestId("request-card")[0]).toHaveAttribute(
        "data-status",
        "disabled"
      )
    )
  })

  it("deletes after confirmation", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      "GET /api/collects": { json: data },
      "DELETE /api/collects": { status: 204 },
    })
    renderWithProviders(<RequestsPage />)
    const cards = await screen.findAllByTestId("request-card")
    await user.click(within(cards[2]!).getByRole("button", { name: "Delete" }))
    expect(api.find("DELETE", "/api/collects")).toHaveLength(0)
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Delete",
      })
    )
    await waitFor(() =>
      expect(api.find("DELETE", "/api/collects")).toHaveLength(1)
    )
    expect(api.find("DELETE", "/api/collects")[0]!.search.get("token")).toBe(
      "gamma"
    )
    await waitFor(() =>
      expect(screen.getAllByTestId("request-card")).toHaveLength(2)
    )
  })

  it("shows guidance when there are no links", async () => {
    routeFetch({ "GET /api/collects": { json: [] } })
    renderWithProviders(<RequestsPage />)
    expect(await screen.findByText("No request links yet")).toBeInTheDocument()
  })
})
