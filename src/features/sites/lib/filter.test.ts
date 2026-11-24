import type { SiteSummary } from "@shared/api"
import { describe, expect, it } from "vitest"

import { filterSites, kindsPresent, sortSites } from "./filter"

const base = {
  spa: false,
  passwordProtected: false,
  hostname: null,
  stats: null,
}
const sites: SiteSummary[] = [
  { ...base, slug: "blog", kind: "static", updatedAt: "2026-01-01T00:00:00Z" },
  {
    ...base,
    slug: "pics",
    kind: "album",
    title: "Summer",
    updatedAt: "2026-03-01T00:00:00Z",
  },
  { ...base, slug: "old", hostname: "docs.example.com" },
]

describe("site filters", () => {
  it("searches slug, title and domain", () => {
    expect(filterSites(sites, "summer", "all").map((s) => s.slug)).toEqual([
      "pics",
    ])
    expect(filterSites(sites, "example", "all").map((s) => s.slug)).toEqual([
      "old",
    ])
  })
  it("treats a missing kind as static", () => {
    expect(filterSites(sites, "", "static").map((s) => s.slug)).toEqual([
      "blog",
      "old",
    ])
  })
  it("lists present kinds and sorts newest first", () => {
    expect(kindsPresent(sites)).toEqual(["static", "album"])
    expect(sortSites(sites).map((s) => s.slug)).toEqual(["pics", "blog", "old"])
  })
})
