import type * as React from "react"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { SiteSummary } from "@shared/api"
import { DEFAULT_FEATURE_FLAGS } from "@shared/api"
import { afterEach, describe, expect, it, vi } from "vitest"

import { renderWithProviders, routeFetch } from "@/test/render-providers"

import { SitesPage } from "./SitesPage"

vi.mock("@/components/page-chrome", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/page-chrome")>()),
  PageBreadcrumb: () => null,
}))
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  Link: ({
    children,
    ...props
  }: { children?: React.ReactNode } & Record<string, unknown>) => (
    <a href="/x" data-to={String(props.to)}>
      {children}
    </a>
  ),
}))

const base = {
  spa: false,
  passwordProtected: false,
  hostname: null,
  stats: null,
}
const sites: SiteSummary[] = [
  {
    ...base,
    slug: "blog",
    kind: "static",
    spa: true,
    passwordProtected: true,
    hostname: "blog.example.com",
  },
  { ...base, slug: "trip", kind: "album", title: "Trip 2026" },
]

function config(over: Record<string, unknown> = {}) {
  return {
    ...DEFAULT_FEATURE_FLAGS,
    apiKey: false,
    sitesHost: "sites.test",
    ...over,
  }
}

afterEach(() => vi.unstubAllGlobals())

describe("SitesPage", () => {
  it("lists sites with address, protection and kind, and filters", async () => {
    const user = userEvent.setup()
    routeFetch({
      "GET /api/config": { json: config() },
      "GET /api/sites": (call) => ({
        json: {
          sitesHost: "sites.test",
          sites: call.search.get("stats")
            ? sites.map((s) => ({
                ...s,
                stats: {
                  objects: 3,
                  size: 2048,
                  cachedAt: "2026-01-01T00:00:00Z",
                },
              }))
            : sites,
        },
      }),
    })
    renderWithProviders(<SitesPage />)
    const cards = await screen.findAllByTestId("site-card")
    expect(cards).toHaveLength(2)
    const text = cards.map((card) => card.textContent ?? "")
    expect(
      text.some(
        (t) =>
          t.includes("blog.example.com") &&
          t.includes("Password") &&
          t.includes("SPA")
      )
    ).toBe(true)
    expect(
      text.some(
        (t) => t.includes("Trip 2026") && t.includes("sites.test/trip/")
      )
    ).toBe(true)
    await waitFor(() =>
      expect(screen.getAllByText(/3 files/).length).toBeGreaterThan(0)
    )

    await user.type(screen.getByRole("searchbox"), "trip")
    expect(screen.getAllByTestId("site-card")).toHaveLength(1)
    await user.clear(screen.getByRole("searchbox"))
    await user.click(screen.getByRole("radio", { name: "Album" }))
    const only = screen.getAllByTestId("site-card")
    expect(only).toHaveLength(1)
    expect(within(only[0]!).getByText("Trip 2026")).toBeInTheDocument()
  })

  it("shows the setup banner when SITES_HOST is missing", async () => {
    routeFetch({
      "GET /api/config": { json: config({ sitesHost: null }) },
      "GET /api/sites": { json: { sitesHost: null, sites } },
    })
    renderWithProviders(<SitesPage />)
    expect(await screen.findByTestId("no-host-banner")).toBeInTheDocument()
    expect(screen.getAllByText(/no public address/i).length).toBeGreaterThan(0)
  })

  it("shows the empty state", async () => {
    routeFetch({
      "GET /api/config": { json: config() },
      "GET /api/sites": { json: { sitesHost: "sites.test", sites: [] } },
    })
    renderWithProviders(<SitesPage />)
    expect(await screen.findByTestId("sites-empty")).toBeInTheDocument()
  })

  it("shows the off state with a way to Settings when the switch is off", async () => {
    routeFetch({ "GET /api/config": { json: config({ sites: false }) } })
    renderWithProviders(<SitesPage />)
    const off = await screen.findByTestId("sites-disabled")
    expect(within(off).getByText(/Open Settings/)).toBeInTheDocument()
  })
})
