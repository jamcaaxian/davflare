import type * as React from "react"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ShareSummary } from "@shared/api"
import { afterEach, describe, expect, it, vi } from "vitest"

import { renderWithProviders, routeFetch } from "@/test/render-providers"

import { SharesPage } from "./SharesPage"

vi.mock("@/components/page-chrome", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/page-chrome")>()),
  PageBreadcrumb: () => null,
}))
vi.mock("@/features/media", () => ({
  FileThumbnail: ({ fallback }: { fallback: React.ReactNode }) => fallback,
}))

const DAY = 86_400_000
function share(
  name: string,
  expiresAt: string | null,
  over: Partial<ShareSummary> = {}
): ShareSummary {
  return {
    token: name,
    key: `Docs/${name}`,
    name,
    expiresAt,
    createdAt: "2026-11-01T00:00:00Z",
    url: `https://davflare.test/share/${name}`,
    extractCode: null,
    hasExtractCode: false,
    isDir: false,
    ...over,
  }
}
const soon = new Date(Date.now() + 3 * DAY + 3600_000).toISOString()
const past = new Date(Date.now() - DAY).toISOString()
const data = [
  share("report.pdf", soon, { extractCode: "k9m2" }),
  share("old.zip", past),
  share("Photos", null, { isDir: true }),
]

afterEach(() => vi.unstubAllGlobals())

describe("SharesPage", () => {
  it("shows each link with its countdown, code and folder marker", async () => {
    routeFetch({
      "GET /api/shares": { json: data },
      "GET /api/stat": {
        json: {
          key: "x",
          kind: "file",
          size: 1,
          etag: null,
          uploaded: null,
          contentType: "application/pdf",
        },
      },
    })
    renderWithProviders(<SharesPage />)
    const cards = await screen.findAllByTestId("share-card")
    expect(cards).toHaveLength(3)
    expect(within(cards[0]!).getByText("4 days left")).toBeInTheDocument()
    expect(within(cards[0]!).getByText("k9m2")).toBeInTheDocument()
    expect(within(cards[1]!).getByText("Expired")).toBeInTheDocument()
    expect(within(cards[2]!).getByText("Never expires")).toBeInTheDocument()
    expect(within(cards[2]!).getByText("Folder")).toBeInTheDocument()
  })

  it("uses the listed targets instead of asking /api/stat per share", async () => {
    const target = {
      key: "Docs/report.pdf",
      kind: "file" as const,
      size: 2048,
      etag: '"e1"',
      uploaded: "2026-11-01T00:00:00Z",
      contentType: "application/pdf",
    }
    const api = routeFetch({
      "GET /api/shares": {
        json: [
          share("report.pdf", soon, { target }),
          share("gone.txt", null, { target: null }),
          share("Photos", null, { isDir: true }),
        ],
      },
      "GET /api/stat": { status: 404 },
    })
    renderWithProviders(<SharesPage />)
    expect(await screen.findAllByTestId("share-card")).toHaveLength(3)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(api.find("GET", "/api/stat")).toHaveLength(0)
  })

  it("filters by status and search", async () => {
    const user = userEvent.setup()
    routeFetch({
      "GET /api/shares": { json: data },
      "GET /api/stat": { status: 404 },
    })
    renderWithProviders(<SharesPage />)
    await screen.findAllByTestId("share-card")

    await user.click(screen.getByRole("button", { name: "Expired" }))
    expect(screen.getAllByTestId("share-card")).toHaveLength(1)
    expect(screen.getByText("old.zip")).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "All" }))
    await user.type(screen.getByRole("searchbox"), "photo")
    expect(screen.getAllByTestId("share-card")).toHaveLength(1)
    await user.clear(screen.getByRole("searchbox"))
    await user.type(screen.getByRole("searchbox"), "zzz")
    expect(await screen.findByText("No matching links")).toBeInTheDocument()
  })

  it("revokes only after confirmation and removes the card", async () => {
    const user = userEvent.setup()
    let remaining = data
    const api = routeFetch({
      "GET /api/shares": () => ({ json: remaining }),
      "GET /api/stat": { status: 404 },
      "DELETE /api/shares": (call) => {
        remaining = remaining.filter(
          (each) => each.token !== call.search.get("token")
        )
        return { status: 204 }
      },
    })
    renderWithProviders(<SharesPage />)
    const cards = await screen.findAllByTestId("share-card")
    await user.click(within(cards[1]!).getByRole("button", { name: "Revoke" }))
    expect(api.find("DELETE", "/api/shares")).toHaveLength(0)

    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Revoke",
      })
    )
    await waitFor(() =>
      expect(api.find("DELETE", "/api/shares")).toHaveLength(1)
    )
    expect(api.find("DELETE", "/api/shares")[0]!.search.get("token")).toBe(
      "old.zip"
    )
    await waitFor(() =>
      expect(screen.getAllByTestId("share-card")).toHaveLength(2)
    )
  })

  it("shows the empty state with guidance", async () => {
    routeFetch({ "GET /api/shares": { json: [] } })
    renderWithProviders(<SharesPage />)
    expect(await screen.findByText("No shared links yet")).toBeInTheDocument()
  })
})
