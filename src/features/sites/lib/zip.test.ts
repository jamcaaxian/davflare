import { zipSync, strToU8 } from "fflate"
import { describe, expect, it, vi } from "vitest"

import {
  deployZip,
  readZip,
  safeArchivePath,
  stripSingleRoot,
  zipProblem,
} from "./zip"

const buffer = (files: Record<string, string>) => {
  const data = zipSync(
    Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))
  )
  return data.buffer.slice(
    data.byteOffset,
    data.byteOffset + data.byteLength
  ) as ArrayBuffer
}

describe("safeArchivePath", () => {
  it("blocks traversal, absolute and drive paths", () => {
    expect(safeArchivePath("../x")).toBeNull()
    expect(safeArchivePath("a/../x")).toBeNull()
    expect(safeArchivePath("/etc/passwd")).toBeNull()
    expect(safeArchivePath("C:\\x")).toBeNull()
    expect(safeArchivePath("a\\b.txt")).toBe("a/b.txt")
  })
})

describe("readZip", () => {
  it("skips macOS junk and unsafe entries", async () => {
    const zip = await readZip(
      buffer({
        "index.html": "hi",
        "__MACOSX/._index.html": "x",
        ".DS_Store": "x",
        "../evil": "x",
      })
    )
    expect(zip.entries.map((e) => e.path)).toEqual(["index.html"])
    expect(zip.skipped).toBeGreaterThanOrEqual(2)
  })
  it("strips one wrapper folder when there is no top-level index", async () => {
    const zip = await readZip(
      buffer({ "dist/index.html": "hi", "dist/a/b.js": "x" })
    )
    expect(zip.strippedRoot).toBe("dist")
    expect(zip.entries.map((e) => e.path).sort()).toEqual([
      "a/b.js",
      "index.html",
    ])
  })
  it("keeps paths when index.html is at the top", () => {
    const entries = [
      { path: "index.html", data: new Uint8Array() },
      { path: "dist/a", data: new Uint8Array() },
    ]
    expect(stripSingleRoot(entries).root).toBeNull()
  })
})

describe("zipProblem", () => {
  it("flags empty and oversized archives", () => {
    expect(zipProblem({ entries: [], totalSize: 0 })).toBe("empty")
    expect(
      zipProblem({
        entries: [{ path: "a", data: new Uint8Array() }],
        totalSize: 300e6,
      })
    ).toBe("too-large")
  })
})

describe("deployZip", () => {
  const entries = [
    { path: "index.html", data: new Uint8Array(4) },
    { path: "css/a.css", data: new Uint8Array(6) },
  ]
  it("prepares the site, uploads every file under sites/<slug>/ and reports bytes", async () => {
    const upload = vi.fn(async () => undefined)
    const prepare = vi.fn(async () => ({}))
    const phases: string[] = []
    const result = await deployZip({
      slug: "demo",
      entries,
      clear: false,
      signal: new AbortController().signal,
      upload,
      prepare,
      onProgress: (p) => phases.push(p.phase),
    })
    expect(prepare).toHaveBeenCalledOnce()
    expect(upload.mock.calls.map((c) => (c as unknown[])[0])).toEqual(
      expect.arrayContaining([
        { folder: "sites/demo/", name: "index.html" },
        { folder: "sites/demo/css/", name: "a.css" },
      ])
    )
    expect(result).toEqual({ files: 2, bytes: 10 })
    expect(phases[0]).toBe("preparing")
    expect(phases.at(-1)).toBe("done")
  })
  it("clears instead of preparing when asked", async () => {
    const clearSite = vi.fn(async () => ({}))
    const prepare = vi.fn(async () => ({}))
    await deployZip({
      slug: "demo",
      entries,
      clear: true,
      signal: new AbortController().signal,
      upload: async () => undefined,
      prepare,
      clearSite,
    })
    expect(clearSite).toHaveBeenCalledWith("demo")
    expect(prepare).not.toHaveBeenCalled()
  })
  it("stops when aborted", async () => {
    const controller = new AbortController()
    const upload = vi.fn(async () => controller.abort())
    await expect(
      deployZip({
        slug: "demo",
        entries,
        clear: false,
        signal: controller.signal,
        upload,
        prepare: async () => ({}),
        concurrency: 1,
      })
    ).rejects.toMatchObject({ name: "AbortError" })
    expect(upload).toHaveBeenCalledTimes(1)
  })
})
