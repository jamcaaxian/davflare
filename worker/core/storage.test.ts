import { describe, expect, it } from "vitest"
import { META } from "@shared/constants"
import { bucket, putDir, putFile, useFreshState } from "../test/helpers"
import {
  isDirectoryMarker,
  logicalMtime,
  Storage,
  thumbnailObjectKey,
  thumbnailRefKey,
} from "./storage"

const DIGEST = "a".repeat(40)

function storage() {
  return new Storage(bucket())
}

async function keys(prefix = ""): Promise<string[]> {
  const listing = await bucket().list({ prefix })
  return listing.objects.map((object) => object.key).sort()
}

describe("Storage", () => {
  useFreshState()

  describe("stat", () => {
    it("distinguishes files, markers, virtual directories and missing keys", async () => {
      await putFile("docs/a.txt", "AAA")
      await putDir("docs")
      await putFile("vdir/inner.txt")
      const s = storage()
      expect((await s.stat("docs/a.txt"))?.kind).toBe("file")
      const marker = await s.stat("docs")
      expect(marker).toMatchObject({ kind: "dir", key: "docs" })
      expect(marker?.kind === "dir" && marker.marker).toBeTruthy()
      expect(await s.stat("vdir")).toEqual({
        kind: "dir",
        key: "vdir",
        marker: null,
      })
      expect(await s.stat("ghost")).toBeNull()
      expect(await s.stat("")).toEqual({ kind: "dir", key: "", marker: null })
    })
  })

  describe("listChildren", () => {
    it("folds markers with delimited prefixes and skips the internal tree", async () => {
      await putDir("docs")
      await putFile("docs/sub/inner.txt")
      await putDir("docs/sub")
      await putFile("docs/a.txt")
      await putFile("_$flaredrive$/config.json", "{}")
      await putFile("z.txt")
      const root = await storage().listAllChildren("")
      expect(root.map((entry) => `${entry.kind}:${entry.key}`).sort()).toEqual([
        "dir:docs",
        "file:z.txt",
      ])
      const docs = await storage().listAllChildren("docs/")
      expect(docs.map((entry) => `${entry.kind}:${entry.name}`).sort()).toEqual(
        ["dir:sub", "file:a.txt"]
      )
    })

    it("pages with limit and cursor", async () => {
      for (const n of [1, 2, 3, 4, 5]) await putFile(`bulk/f${n}.txt`)
      const s = storage()
      const page1 = await s.listChildren("bulk/", { limit: 2 })
      expect(page1.entries.map((entry) => entry.name)).toEqual([
        "f1.txt",
        "f2.txt",
      ])
      const page2 = await s.listChildren("bulk/", {
        limit: 2,
        cursor: page1.cursor,
      })
      const page3 = await s.listChildren("bulk/", {
        limit: 2,
        cursor: page2.cursor,
      })
      expect(page3.entries.map((entry) => entry.name)).toEqual(["f5.txt"])
      expect(page3.cursor).toBeUndefined()
    })

    it("folds a file and a folder with the same name into a directory", async () => {
      await putFile("clash")
      await putFile("clash/child.txt")
      const [entry] = await storage().listAllChildren("")
      expect(entry).toMatchObject({ kind: "dir", key: "clash" })
    })
  })

  describe("walk / collectTree", () => {
    it("collects descendants without the marker and refuses oversized trees before mutating", async () => {
      await putDir("t")
      for (const n of [1, 2, 3]) await putFile(`t/${n}.txt`)
      const s = storage()
      expect((await s.collectTree("t")).map((object) => object.key)).toEqual([
        "t/1.txt",
        "t/2.txt",
        "t/3.txt",
      ])
      await expect(s.collectTree("t", 2)).rejects.toMatchObject({
        status: 400,
        code: "too_many_objects",
      })
      await expect(s.deleteTree("t", { limit: 2 })).rejects.toMatchObject({
        code: "too_many_objects",
      })
      expect(await keys("t")).toHaveLength(4)
    })
  })

  describe("ensureParents / ensureDirectory", () => {
    it("creates missing ancestor markers only", async () => {
      await putFile("a")
      await storage().ensureParents("a/b/c/file.txt")
      expect(isDirectoryMarker(await bucket().head("a/b"))).toBe(true)
      expect(isDirectoryMarker(await bucket().head("a/b/c"))).toBe(true)
      // an existing object is left alone
      expect(isDirectoryMarker(await bucket().head("a"))).toBe(false)
      expect(await bucket().head("a/b/c/file.txt")).toBeNull()
    })

    it("reports mkdir outcomes", async () => {
      const s = storage()
      expect(await s.ensureDirectory("x/y")).toBe("created")
      expect(isDirectoryMarker(await bucket().head("x"))).toBe(true)
      expect(await s.ensureDirectory("x/y")).toBe("directory")
      await putFile("v/inner.txt")
      expect(await s.ensureDirectory("v")).toBe("prefix")
      await putFile("f.txt")
      expect(await s.ensureDirectory("f.txt")).toBe("file")
    })
  })

  describe("copyObject / mtime", () => {
    it("streams the body, keeps metadata and pins the logical mtime, without lock state", async () => {
      await putFile("src.txt", "hello", {
        httpMetadata: { contentType: "text/plain" },
        customMetadata: {
          keep: "1",
          lock_records: "[]",
          lock_token: "t",
          [META.thumbnail]: DIGEST,
        },
      })
      const source = (await bucket().head("src.txt"))!
      await storage().copyObject("src.txt", "dst.txt")
      const copy = (await bucket().get("dst.txt"))!
      expect(await copy.text()).toBe("hello")
      expect(copy.httpMetadata?.contentType).toBe("text/plain")
      expect(copy.customMetadata).toMatchObject({
        keep: "1",
        [META.thumbnail]: DIGEST,
      })
      expect(copy.customMetadata?.lock_records).toBeUndefined()
      expect(copy.customMetadata?.lock_token).toBeUndefined()
      expect(logicalMtime(copy).getTime()).toBe(source.uploaded.getTime())
      expect(
        await bucket().head(thumbnailRefKey(DIGEST, "dst.txt"))
      ).not.toBeNull()
    })

    it("prefers customMetadata.mtime over uploaded", async () => {
      await putFile("m.txt", "x", {
        customMetadata: { [META.mtime]: "1700000000000" },
      })
      expect(logicalMtime((await bucket().head("m.txt"))!).getTime()).toBe(
        1700000000000
      )
    })
  })

  describe("files", () => {
    it("copyFile refuses existing targets unless overwrite, and refuses directories", async () => {
      await putFile("a.txt", "A")
      await putFile("b.txt", "B")
      await putDir("dir")
      const s = storage()
      await expect(s.copyFile("a.txt", "b.txt")).rejects.toMatchObject({
        status: 409,
      })
      await s.copyFile("a.txt", "b.txt", { overwrite: true })
      expect(await (await bucket().get("b.txt"))!.text()).toBe("A")
      await expect(s.copyFile("dir", "dir2")).rejects.toMatchObject({
        status: 400,
      })
      await expect(s.copyFile("ghost", "g2")).rejects.toMatchObject({
        status: 404,
      })
    })

    it("moveFile copies, deletes the source and moves the thumbnail ref", async () => {
      await putFile("p.jpg", "img", {
        customMetadata: { [META.thumbnail]: DIGEST },
      })
      await bucket().put(thumbnailRefKey(DIGEST, "p.jpg"), "")
      await bucket().put(thumbnailObjectKey(DIGEST), "png")
      await storage().moveFile("p.jpg", "album/p.jpg")
      expect(await bucket().head("p.jpg")).toBeNull()
      expect(await bucket().head("album/p.jpg")).not.toBeNull()
      expect(isDirectoryMarker(await bucket().head("album"))).toBe(true)
      expect(await bucket().head(thumbnailRefKey(DIGEST, "p.jpg"))).toBeNull()
      expect(
        await bucket().head(thumbnailRefKey(DIGEST, "album/p.jpg"))
      ).not.toBeNull()
      expect(await bucket().head(thumbnailObjectKey(DIGEST))).not.toBeNull()
    })
  })

  describe("trees", () => {
    async function seedTree() {
      await putDir("src")
      await putFile("src/a.txt", "A")
      await putFile("src/sub/b.txt", "B")
    }

    it("copyTree copies everything and keeps the source", async () => {
      await seedTree()
      const result = await storage().copyTree("src", "copy")
      expect(result.copied).toBe(3)
      expect(await keys("copy")).toEqual([
        "copy",
        "copy/a.txt",
        "copy/sub/b.txt",
      ])
      expect(await keys("src")).toEqual(["src", "src/a.txt", "src/sub/b.txt"])
    })

    it("moveTree moves a virtual directory and creates a target marker", async () => {
      await putFile("v/a.txt")
      await storage().moveTree("v", "w")
      expect(await keys("v")).toEqual([])
      expect(await keys("w")).toEqual(["w", "w/a.txt"])
      expect(isDirectoryMarker(await bucket().head("w"))).toBe(true)
    })

    it("refuses an existing target without overwrite and never touches it", async () => {
      await seedTree()
      await putFile("dst/keep.txt", "K")
      await expect(storage().moveTree("src", "dst")).rejects.toMatchObject({
        status: 409,
      })
      expect(await keys("dst")).toEqual(["dst/keep.txt"])
      expect(await keys("src")).toHaveLength(3)
    })

    it("overwrite replaces the target: copies first, then removes stale entries", async () => {
      await seedTree()
      await putFile("dst/a.txt", "old")
      await putFile("dst/stale.txt", "S")
      const result = await storage().moveTree("src", "dst", { overwrite: true })
      expect(await keys("dst")).toEqual(["dst", "dst/a.txt", "dst/sub/b.txt"])
      expect(await (await bucket().get("dst/a.txt"))!.text()).toBe("A")
      expect(await keys("src")).toEqual([])
      expect(result.deleted).toBe(4)
    })

    it("refuses moving a directory into itself and missing sources", async () => {
      await seedTree()
      await expect(
        storage().moveTree("src", "src/inner")
      ).rejects.toMatchObject({ status: 400 })
      await expect(storage().moveTree("ghost", "x")).rejects.toMatchObject({
        status: 404,
      })
    })

    it("deleteTree removes descendants and the marker, and collects orphaned thumbnails", async () => {
      await seedTree()
      await putFile("src/pic.jpg", "x", {
        customMetadata: { [META.thumbnail]: DIGEST },
      })
      await bucket().put(thumbnailRefKey(DIGEST, "src/pic.jpg"), "")
      await bucket().put(thumbnailObjectKey(DIGEST), "png")
      expect(await storage().deleteTree("src")).toBe(4)
      expect(await keys("src")).toEqual([])
      expect(await bucket().head(thumbnailObjectKey(DIGEST))).toBeNull()
    })

    it("keeps a shared thumbnail while another ref remains", async () => {
      await putFile("one.jpg", "x", {
        customMetadata: { [META.thumbnail]: DIGEST },
      })
      await putFile("two.jpg", "x", {
        customMetadata: { [META.thumbnail]: DIGEST },
      })
      await bucket().put(thumbnailRefKey(DIGEST, "one.jpg"), "")
      await bucket().put(thumbnailRefKey(DIGEST, "two.jpg"), "")
      await bucket().put(thumbnailObjectKey(DIGEST), "png")
      await storage().deleteObjects([(await bucket().head("one.jpg"))!])
      expect(await bucket().head(thumbnailObjectKey(DIGEST))).not.toBeNull()
    })
  })

  describe("deleteKeys", () => {
    // 1,205 objects: seeded 100 at a time, with headroom for a loaded machine.
    it("deletes in batches of at most 1000", { timeout: 30_000 }, async () => {
      const many = Array.from(
        { length: 1205 },
        (_, i) => `many/${String(i).padStart(4, "0")}`
      )
      for (let i = 0; i < many.length; i += 100) {
        await Promise.all(
          many.slice(i, i + 100).map((key) => bucket().put(key, ""))
        )
      }
      await storage().deleteKeys(many)
      expect(await keys("many/")).toEqual([])
    })
  })

  describe("rewriteMetadata", () => {
    it("rewrites under an etag condition and pins mtime", async () => {
      await putFile("doc.txt", "body", { customMetadata: { a: "1" } })
      const before = (await bucket().head("doc.txt"))!
      const result = await storage().rewriteMetadata("doc.txt", (meta) => ({
        ...meta,
        b: "2",
      }))
      expect(result).not.toBeNull()
      const after = (await bucket().get("doc.txt"))!
      expect(await after.text()).toBe("body")
      expect(after.customMetadata).toMatchObject({ a: "1", b: "2" })
      expect(logicalMtime(after).getTime()).toBe(before.uploaded.getTime())
      // (Identical-bytes races are guarded by `uploadedBefore`, which the local R2 simulator does
      // not evaluate on put; the content-change race below is the invariant that matters.)
    })

    it("loses against a concurrent content change", async () => {
      await putFile("doc.txt", "v1")
      const read = (await bucket().head("doc.txt"))!
      await putFile("doc.txt", "v2")
      expect(
        await storage().rewriteMetadata("doc.txt", (meta) => meta, {
          expected: read,
        })
      ).toBeNull()
      expect(await (await bucket().get("doc.txt"))!.text()).toBe("v2")
    })
  })

  describe("putFile", () => {
    it("stores mtime and creates parents on request", async () => {
      await storage().putFile("deep/er/file.txt", "x", {
        contentType: "text/plain",
        mtime: 1234,
        ensureParents: true,
      })
      const object = (await bucket().head("deep/er/file.txt"))!
      expect(object.customMetadata?.[META.mtime]).toBe("1234")
      expect(isDirectoryMarker(await bucket().head("deep/er"))).toBe(true)
    })
  })
})
