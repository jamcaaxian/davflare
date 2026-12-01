import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { TrashItem } from "@shared/api"
import { afterEach, describe, expect, it, vi } from "vitest"

import { renderWithProviders, routeFetch } from "@/test/render-providers"

import { TrashPage } from "./TrashPage"

vi.mock("@/components/page-chrome", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/page-chrome")>()),
  PageBreadcrumb: () => null,
}))
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  }),
}))

const { toast } = await import("sonner")

const DAY = 86_400_000
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString()
function item(
  name: string,
  days: number,
  over: Partial<TrashItem> = {}
): TrashItem {
  return {
    trashKey: `k-${name}`,
    originalKey: `Docs/${name}`,
    name,
    deletedAt: ago(days),
    size: 2048,
    ...over,
  }
}
const data = [
  item("today.txt", 0),
  item("old.pdf", 10),
  item("moving.zip", 0.2, { pending: true }),
]

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe("TrashPage", () => {
  it("groups by day and shows the auto-purge countdown and pending items", async () => {
    routeFetch({ "GET /api/trash": { json: data } })
    renderWithProviders(<TrashPage />)
    const rows = await screen.findAllByTestId("trash-row")
    expect(rows).toHaveLength(3)
    expect(screen.getByText("Today")).toBeInTheDocument()
    const old = rows.find((row) => within(row).queryByText("old.pdf"))!
    expect(
      within(old).getByText("Deleted automatically in 20 days")
    ).toBeInTheDocument()
    const moving = rows.find((row) => within(row).queryByText("moving.zip"))!
    expect(within(moving).getByText("Still moving")).toBeInTheDocument()
    expect(
      within(moving).getByRole("button", { name: /Restore/ })
    ).toBeEnabled()
  })

  it("searches by name and original folder", async () => {
    const user = userEvent.setup()
    routeFetch({ "GET /api/trash": { json: data } })
    renderWithProviders(<TrashPage />)
    await screen.findAllByTestId("trash-row")
    await user.type(screen.getByRole("searchbox"), "old")
    expect(screen.getAllByTestId("trash-row")).toHaveLength(1)
    await user.clear(screen.getByRole("searchbox"))
    await user.type(screen.getByRole("searchbox"), "nothing")
    expect(await screen.findByText("Nothing matches")).toBeInTheDocument()
  })

  it("restores an item and removes it from the list", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      "GET /api/trash": { json: data },
      "POST /api/trash": (call) => ({
        json: (call.body as { trashKeys: string[] }).trashKeys.map(
          (trashKey) => ({ trashKey, status: "restored" })
        ),
      }),
    })
    renderWithProviders(<TrashPage />)
    const rows = await screen.findAllByTestId("trash-row")
    const target = rows.find((row) => within(row).queryByText("old.pdf"))!
    await user.click(within(target).getByRole("button", { name: /Restore/ }))
    await waitFor(() =>
      expect(screen.getAllByTestId("trash-row")).toHaveLength(2)
    )
    const call = api.find("POST", "/api/trash")[0]!
    expect(call.search.get("action")).toBe("restore")
    expect(call.body).toEqual({ trashKeys: ["k-old.pdf"] })
    expect(toast.success).toHaveBeenCalled()
  })

  it("explains a name conflict and keeps the item", async () => {
    const user = userEvent.setup()
    routeFetch({
      "GET /api/trash": { json: data },
      "POST /api/trash": {
        json: [
          { trashKey: "k-old.pdf", status: "conflict", message: "exists" },
        ],
      },
    })
    renderWithProviders(<TrashPage />)
    const rows = await screen.findAllByTestId("trash-row")
    await user.click(
      within(rows.find((row) => within(row).queryByText("old.pdf"))!).getByRole(
        "button",
        { name: /Restore/ }
      )
    )
    await waitFor(() => expect(toast.warning).toHaveBeenCalledTimes(1))
    expect(vi.mocked(toast.warning).mock.calls[0]![0]).toMatch(
      /same name is already in its folder/
    )
    expect(screen.getAllByTestId("trash-row")).toHaveLength(3)
  })

  it("deletes one item forever only after confirmation", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      "GET /api/trash": { json: data },
      "DELETE /api/trash": { status: 204 },
    })
    renderWithProviders(<TrashPage />)
    const rows = await screen.findAllByTestId("trash-row")
    await user.click(
      within(rows.find((row) => within(row).queryByText("old.pdf"))!).getByRole(
        "button",
        { name: "Delete forever" }
      )
    )
    expect(api.find("DELETE", "/api/trash")).toHaveLength(0)
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Delete forever",
      })
    )
    await waitFor(() =>
      expect(api.find("DELETE", "/api/trash")).toHaveLength(1)
    )
    expect(api.find("DELETE", "/api/trash")[0]!.body).toEqual({
      trashKeys: ["k-old.pdf"],
    })
    await waitFor(() =>
      expect(screen.getAllByTestId("trash-row")).toHaveLength(2)
    )
  })

  it("empties the trash after a second confirmation", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      "GET /api/trash": { json: data },
      "DELETE /api/trash": { status: 204 },
    })
    renderWithProviders(<TrashPage />)
    await screen.findAllByTestId("trash-row")
    await user.click(screen.getByRole("button", { name: "Empty trash" }))
    expect(api.find("DELETE", "/api/trash")).toHaveLength(0)
    const dialog = await screen.findByRole("alertdialog")
    expect(within(dialog).getByText(/All 3 items/)).toBeInTheDocument()
    await user.click(
      within(dialog).getByRole("button", { name: "Empty trash" })
    )
    await waitFor(() =>
      expect(api.find("DELETE", "/api/trash")).toHaveLength(1)
    )
    expect(api.find("DELETE", "/api/trash")[0]!.body).toEqual({ all: true })
    expect(await screen.findByText("The trash is empty")).toBeInTheDocument()
  })
})
