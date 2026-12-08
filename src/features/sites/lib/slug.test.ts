import { describe, expect, it } from "vitest"

import { slugConflict, slugProblem, sourceKey, suggestSlugFor } from "./slug"

describe("slugProblem", () => {
  it("accepts legal slugs and normalises case and spaces", () => {
    expect(slugProblem("my-site")).toBeNull()
    expect(slugProblem("  My-Site ")).toBeNull()
  })
  it("rejects empty, leading hyphen, symbols and over-long slugs", () => {
    expect(slugProblem("")).toBe("empty")
    expect(slugProblem("-a")).toBe("invalid")
    expect(slugProblem("a_b")).toBe("invalid")
    expect(slugProblem("a".repeat(64))).toBe("invalid")
  })
})

describe("suggestSlugFor", () => {
  it("slugifies latin names and falls back for others", () => {
    expect(suggestSlugFor("My Photos 2024", "x")).toBe("my-photos-2024")
    expect(suggestSlugFor("相册", "album")).toBe("album")
  })
})

describe("slugConflict", () => {
  const free = { exists: false, kind: null, source: null } as const
  it("is silent for free addresses", () => {
    expect(slugConflict(free, "static", "a")).toBeNull()
  })
  it("flags another kind", () => {
    expect(
      slugConflict({ exists: true, kind: "album", source: null }, "docs", null)
    ).toEqual({ type: "kind", existing: "album" })
  })
  it("lets generated kinds republish silently", () => {
    expect(
      slugConflict({ exists: true, kind: "album", source: null }, "album", null)
    ).toBeNull()
  })
  it("compares sources for static and dir", () => {
    expect(
      slugConflict({ exists: true, kind: "dir", source: "a" }, "dir", "a")
    ).toBeNull()
    expect(
      slugConflict({ exists: true, kind: "dir", source: "a" }, "dir", "b")
    ).toEqual({ type: "source", source: "a" })
    expect(
      slugConflict(
        { exists: true, kind: "static", source: null },
        "static",
        "b"
      )
    ).toEqual({ type: "static" })
    expect(
      slugConflict({ exists: true, kind: "dir", source: null }, "dir", "b")
    ).toBeNull()
  })
  it("asks before a nav page replaces another site, not before its own republish", () => {
    expect(
      slugConflict({ exists: true, kind: "static", source: null }, "nav", null)
    ).toEqual({ type: "kind", existing: "static" })
    expect(
      slugConflict({ exists: true, kind: "album", source: "a" }, "nav", null)
    ).toEqual({ type: "kind", existing: "album" })
    expect(
      slugConflict({ exists: true, kind: "nav", source: null }, "nav", null)
    ).toBeNull()
  })
})

describe("sourceKey", () => {
  it("strips slashes", () => expect(sourceKey("/a/b/")).toBe("a/b"))
})
