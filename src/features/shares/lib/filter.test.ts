import { describe, expect, it } from "vitest"
import type { ShareSummary } from "@shared/api"

import { filterShares } from "./filter"

const now = Date.parse("2026-11-24T12:00:00Z")
function share(name: string, expiresAt: string | null): ShareSummary {
  return {
    token: name,
    key: `Docs/${name}`,
    name,
    expiresAt,
    createdAt: "2026-11-01T00:00:00Z",
    url: `https://x/share/${name}`,
    extractCode: null,
    hasExtractCode: false,
    isDir: false,
  }
}
const shares = [
  share("Report.pdf", "2026-12-01T00:00:00Z"),
  share("old.zip", "2026-11-01T00:00:00Z"),
  share("Forever.txt", null),
]

describe("filterShares", () => {
  it("splits active and expired (never-expiring counts as active)", () => {
    expect(filterShares(shares, "", "active", now).map((s) => s.name)).toEqual([
      "Report.pdf",
      "Forever.txt",
    ])
    expect(filterShares(shares, "", "expired", now).map((s) => s.name)).toEqual(
      ["old.zip"]
    )
    expect(filterShares(shares, "", "all", now)).toHaveLength(3)
  })
  it("searches names and paths, ignoring case and padding", () => {
    expect(
      filterShares(shares, "  REPORT ", "all", now).map((s) => s.name)
    ).toEqual(["Report.pdf"])
    expect(
      filterShares(shares, "docs/old", "all", now).map((s) => s.name)
    ).toEqual(["old.zip"])
    expect(filterShares(shares, "nothing", "all", now)).toEqual([])
  })
  it("combines search and status", () => {
    expect(filterShares(shares, "old", "active", now)).toEqual([])
  })
})
