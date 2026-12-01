import { describe, expect, it } from "vitest"
import {
  ancestorKeys,
  basename,
  cleanPath,
  encodeKeyForUrl,
  extension,
  isInternalKey,
  isWithinRoot,
  joinKey,
  normalizeFileKey,
  normalizeFolderPrefix,
  normalizeKey,
  parentKey,
  splitNameExt,
  uniqueName,
} from "./paths"

describe("cleanPath", () => {
  it("trims, converts backslashes and strips leading slashes but never URL-decodes", () => {
    expect(cleanPath("  /a\\b/c ")).toBe("a/b/c")
    expect(cleanPath("a/%2e")).toBe("a/%2e")
    expect(cleanPath("a%2Fb.txt")).toBe("a%2Fb.txt")
    expect(cleanPath(null)).toBe("")
  })
})

describe("normalizeKey", () => {
  it("joins clean segments and strips a trailing slash", () => {
    expect(normalizeKey("docs/./a//b/")).toEqual({ ok: true, key: "docs/a/b" })
    expect(normalizeKey("dir/%2e%2e")).toEqual({ ok: true, key: "dir/%2e%2e" })
    expect(normalizeKey("笔记 本/a+b & c #1 100%.txt")).toEqual({
      ok: true,
      key: "笔记 本/a+b & c #1 100%.txt",
    })
  })

  it("reports the problem instead of guessing", () => {
    expect(normalizeKey("")).toEqual({ ok: false, problem: "missing" })
    expect(normalizeKey("/./")).toEqual({ ok: false, problem: "missing" })
    expect(normalizeKey("docs/../etc")).toEqual({
      ok: false,
      problem: "invalid",
    })
    expect(normalizeKey("_$flaredrive$")).toEqual({
      ok: false,
      problem: "internal",
    })
    expect(normalizeKey("_$flaredrive$/apikeys")).toEqual({
      ok: false,
      problem: "internal",
    })
  })
})

describe("normalizeFileKey", () => {
  it("rejects a trailing slash", () => {
    expect(normalizeFileKey("a/b.txt")).toEqual({ ok: true, key: "a/b.txt" })
    expect(normalizeFileKey("a/b/")).toEqual({
      ok: false,
      problem: "directory",
    })
    expect(normalizeFileKey("dir/%2e")).toEqual({ ok: true, key: "dir/%2e" })
  })
})

describe("normalizeFolderPrefix", () => {
  it("returns '' for the root and 'a/b/' otherwise", () => {
    expect(normalizeFolderPrefix("")).toEqual({ ok: true, key: "" })
    expect(normalizeFolderPrefix("/")).toEqual({ ok: true, key: "" })
    expect(normalizeFolderPrefix("docs")).toEqual({ ok: true, key: "docs/" })
    expect(normalizeFolderPrefix("a%2Fb/")).toEqual({ ok: true, key: "a%2Fb/" })
    expect(normalizeFolderPrefix("a/../b")).toEqual({
      ok: false,
      problem: "invalid",
    })
    expect(normalizeFolderPrefix("_$flaredrive$/x")).toEqual({
      ok: false,
      problem: "internal",
    })
  })
})

describe("isInternalKey", () => {
  it("matches the internal tree, including nested bare roots", () => {
    expect(isInternalKey("_$flaredrive$")).toBe(true)
    expect(isInternalKey("_$flaredrive$/config.json")).toBe(true)
    expect(isInternalKey("wrap/_$flaredrive$")).toBe(true)
    expect(isInternalKey("a/_$flaredrive$/b")).toBe(true)
  })

  it("does not match lookalike user folders", () => {
    expect(isInternalKey("_$flaredrive$backup")).toBe(false)
    expect(isInternalKey("photos/_$flaredrive$x/y")).toBe(false)
  })
})

describe("key helpers", () => {
  it("parentKey / basename / joinKey", () => {
    expect(parentKey("a/b/c.txt")).toBe("a/b")
    expect(parentKey("c.txt")).toBe("")
    expect(parentKey("a/b/")).toBe("a")
    expect(basename("a/b/c.txt")).toBe("c.txt")
    expect(basename("a/b/")).toBe("b")
    expect(joinKey("", "x")).toBe("x")
    expect(joinKey("a/b/", "x")).toBe("a/b/x")
    expect(joinKey("a/b", "x")).toBe("a/b/x")
  })

  it("splitNameExt / extension", () => {
    expect(splitNameExt("photo.tar.gz")).toEqual({
      stem: "photo.tar",
      ext: ".gz",
    })
    expect(splitNameExt(".env")).toEqual({ stem: ".env", ext: "" })
    expect(extension("IMG_0001.JPG")).toBe("jpg")
    expect(extension("README")).toBe("")
  })

  it("encodeKeyForUrl encodes each segment", () => {
    expect(encodeKeyForUrl("a b/c#d/100%.txt")).toBe("a%20b/c%23d/100%25.txt")
  })

  it("ancestorKeys lists parents from the top", () => {
    expect(ancestorKeys("a/b/c.txt")).toEqual(["a", "a/b"])
    expect(ancestorKeys("c.txt")).toEqual([])
  })

  it("isWithinRoot treats an empty root as everything", () => {
    expect(isWithinRoot("a/b", "")).toBe(true)
    expect(isWithinRoot("a/b", null)).toBe(true)
    expect(isWithinRoot("Photos", "Photos")).toBe(true)
    expect(isWithinRoot("Photos/2024/a.jpg", "Photos/")).toBe(true)
    expect(isWithinRoot("PhotosX/a.jpg", "Photos")).toBe(false)
    expect(isWithinRoot("Docs/a.jpg", "Photos")).toBe(false)
  })

  it("uniqueName appends (n) before the extension", () => {
    expect(uniqueName("a.txt", new Set())).toBe("a.txt")
    expect(uniqueName("a.txt", new Set(["a.txt"]))).toBe("a (2).txt")
    expect(uniqueName("a.txt", new Set(["a.txt", "a (2).txt"]))).toBe(
      "a (3).txt"
    )
    expect(uniqueName("Makefile", new Set(["Makefile"]))).toBe("Makefile (2)")
  })
})
