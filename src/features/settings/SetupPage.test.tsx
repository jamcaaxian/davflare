import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { SetupCheck, SetupResponse } from "@shared/api"
import { afterEach, describe, expect, it, vi } from "vitest"

import { CONFIG, ME, renderApp } from "@/test/app-harness"
import { routeFetch } from "@/test/render-providers"

afterEach(() => vi.unstubAllGlobals())

const check = (
  id: SetupCheck["id"],
  status: SetupCheck["status"],
  title: string,
  message = ""
): SetupCheck => ({
  id,
  status,
  title: { zh: title, en: title },
  message: { zh: message, en: message },
  durationMs: 12,
})

const report = (checks: SetupCheck[]): SetupResponse => ({
  checks,
  allApplicableGreen: !checks.some((c) => c.status === "red"),
  origin: "https://drive.test",
  mcpUrl: "https://drive.test/mcp",
  mcpJson: '{ "mcpServers": {} }',
  webdavUrl: "https://drive.test/webdav/",
  sitesHost: null,
  checkedAt: new Date().toISOString(),
})

const shell = {
  "GET /api/auth/me": { json: ME },
  "GET /api/config": { json: CONFIG },
}

describe("SetupPage", () => {
  it("puts problems first and survives the expected red MCP check", async () => {
    routeFetch({
      ...shell,
      "GET /api/setup": {
        json: report([
          check("r2", "green", "R2 bucket"),
          check("mcp", "red", "MCP endpoint", "/mcp answered 501."),
          check("sitesHost", "skipped", "Sites hostname"),
          check("https", "warn", "HTTPS", "Plain HTTP."),
        ]),
      },
    })
    renderApp("/setup")
    await screen.findByTestId("setup-summary")
    const rows = await waitFor(() => {
      const found = [
        ...document.querySelectorAll<HTMLElement>("li[data-status]"),
      ]
      expect(found).toHaveLength(4)
      return found
    })
    expect(rows.map((row) => row.getAttribute("data-status"))).toEqual([
      "red",
      "warn",
      "green",
      "skipped",
    ])
    expect(within(rows[0]!).getByText("/mcp answered 501.")).toBeInTheDocument()
    expect(screen.getByTestId("setup-summary")).toHaveAttribute(
      "data-overall",
      "issues"
    )
    expect(screen.getByText("1 to fix")).toBeInTheDocument()
  })

  it("reports all clear and re-checks on demand", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      ...shell,
      "GET /api/setup": { json: report([check("r2", "green", "R2 bucket")]) },
    })
    renderApp("/setup")
    expect(await screen.findByText("All set")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Check again" }))
    await waitFor(() => expect(api.find("GET", "/api/setup")).toHaveLength(2))
  })

  it("explains when the check cannot run", async () => {
    routeFetch({
      ...shell,
      "GET /api/setup": { status: 500, json: { error: "internal" } },
    })
    renderApp("/setup")
    expect(
      await screen.findByText(/The check couldn't run/)
    ).toBeInTheDocument()
  })
})
