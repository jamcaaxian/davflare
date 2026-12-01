import type { SetupCheck } from "@shared/api"
import { describe, expect, it } from "vitest"

import { setupDocsUrl, sortChecks, summarizeChecks } from "./setup"

const check = (
  id: SetupCheck["id"],
  status: SetupCheck["status"]
): SetupCheck => ({
  id,
  status,
  title: { zh: id, en: id },
  message: { zh: "", en: "" },
})

describe("setup helpers", () => {
  const checks = [
    check("r2", "green"),
    check("mcp", "red"),
    check("https", "warn"),
    check("sitesHost", "skipped"),
    check("webdav", "green"),
  ]

  it("sorts red, warn, green, skipped and keeps the original order inside a group", () => {
    expect(sortChecks(checks).map((c) => c.id)).toEqual([
      "mcp",
      "https",
      "r2",
      "webdav",
      "sitesHost",
    ])
  })

  it("summarises", () => {
    expect(summarizeChecks(checks)).toMatchObject({
      red: 1,
      warn: 1,
      green: 2,
      skipped: 1,
      overall: "issues",
    })
    expect(summarizeChecks(checks.slice(0, 1)).overall).toBe("ready")
    expect(
      summarizeChecks([check("r2", "green"), check("https", "warn")]).overall
    ).toBe("warnings")
  })

  it("links the localized doc", () => {
    expect(setupDocsUrl("deploy", "zh")).toMatch(/docs\/deploy\.zh-CN\.md$/)
    expect(setupDocsUrl("API", "en")).toMatch(/docs\/API\.md$/)
  })
})
