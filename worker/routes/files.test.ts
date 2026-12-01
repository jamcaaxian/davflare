import { describe, expect, it } from "vitest"
import type { ListItem, ListResponse } from "@shared/api/files"
import type { PhotoIndexFile } from "@shared/api/photos"
import { META, R2_KEYS } from "@shared/constants"
import {
  bucket,
  call,
  createToken,
  login,
  ownerBasic,
  putDir,
  putFile,
  seedLegacyToken,
  useFreshState,
} from "../test/helpers"
import { photoIndexKey } from "../services/photos/index-file"

const API_KEY = "fd_test_key_1234567890"
const key = { "X-Api-Key": API_KEY }

async function list(path: string, headers: Record<string, string> = key) {
  return call(`/api/list${path}`, { headers })
}

async function items(path: string): Promise<ListItem[]> {
  const res = await list(path)
  expect(res.status).toBe(200)
  return ((await res.json()) as ListResponse).items
}

describe("GET /api/list", () => {
  useFreshState()

  describe("auth and validation", () => {
    it("401 without or with an invalid key, with the legacy messages", async () => {
      const anonymous = await call("/api/list")
      expect(anonymous.status).toBe(401)
      expect(await anonymous.text()).toBe("缺少 API 密钥")
      await seedLegacyToken(API_KEY)
      const invalid = await list("", { "X-Api-Key": "fd_wrong" })
      expect(invalid.status).toBe(401)
      expect(await invalid.text()).toBe("无效的 API 密钥")
    })

    it("400 for .. and the internal tree; limit validation", async () => {
      await seedLegacyToken(API_KEY)
      const dotDot = await list("?path=docs/../etc")
      expect(dotDot.status).toBe(400)
      expect(await dotDot.text()).toBe("路径不合法")
      const internal = await list("?path=_$flaredrive$")
      expect(internal.status).toBe(400)
      expect(await internal.text()).toBe("禁止访问内部目录")
      for (const limit of ["0", "abc", "2.5", "1001", "-3"]) {
        const res = await list(`?limit=${limit}`)
        expect(res.status).toBe(400)
        expect(await res.text()).toContain("limit")
      }
      expect((await list("?limit=1000")).status).toBe(200)
    })

    it("accepts the owner (session and Basic) — v2 addition", async () => {
      await putFile("a.txt")
      expect(
        (await list("?path=", { Authorization: ownerBasic() })).status
      ).toBe(200)
      const cookie = await login()
      expect((await call("/api/list?path=", { cookie })).status).toBe(200)
    })

    it("tokens need the api scope", async () => {
      const { key: device } = await createToken({ name: "dav", kind: "device" })
      const res = await list("?path=", {
        Authorization: `Bearer ${device}`,
        Accept: "application/json",
      })
      expect(res.status).toBe(403)
      expect(await res.json()).toMatchObject({ error: { code: "forbidden" } })
    })

    it("confines rooted tokens to their folder", async () => {
      await putFile("Photos/2024/a.jpg")
      await putFile("Docs/b.txt")
      const { key: rooted } = await createToken({
        name: "photos",
        root: "Photos",
        scopes: ["api"],
      })
      const auth = { Authorization: `Bearer ${rooted}` }
      expect((await list("?path=Photos/2024/", auth)).status).toBe(200)
      expect((await list("?path=Photos", auth)).status).toBe(200)
      expect((await list("?path=Docs", auth)).status).toBe(403)
      expect((await list("?path=", auth)).status).toBe(403)
      expect(
        (await call("/api/stat?path=Docs/b.txt", { headers: auth })).status
      ).toBe(403)
    })
  })

  describe("folding and sorting", () => {
    it("root: complete file fields, internal prefix filtered", async () => {
      await seedLegacyToken(API_KEY)
      await putFile("b.txt", "BBBB")
      await putFile("a.txt", "A")
      const body = (await (await list("")).json()) as ListResponse
      expect(body.nextCursor).toBeUndefined()
      expect(body.items.map((item) => item.name)).toEqual(["a.txt", "b.txt"])
      const [first] = body.items
      expect(first).toMatchObject({
        key: "a.txt",
        isDir: false,
        size: 1,
        contentType: "text/plain",
      })
      expect(first!.etag).toMatch(/^"[0-9a-f]{32}"$/)
      expect(Number.isFinite(Date.parse(first!.uploaded ?? ""))).toBe(true)
      expect(first!.updated).toBe(first!.uploaded)
    })

    it("marker and delimited prefix fold into one directory entry, directories first", async () => {
      await seedLegacyToken(API_KEY)
      await putDir("docs")
      await putFile("docs/a.txt")
      await putFile("docs/sub/inner.txt")
      await putFile("z.txt")
      const docs = await items("?path=docs")
      expect(docs.map((item) => item.name)).toEqual(["sub", "a.txt"])
      expect(docs[0]).toMatchObject({ key: "docs/sub", isDir: true, size: 0 })
    })

    it("virtual directories have uploaded and etag null", async () => {
      await seedLegacyToken(API_KEY)
      await putFile("vdir/inner.txt")
      const [vdir] = await items("?path=")
      expect(vdir).toMatchObject({
        key: "vdir",
        name: "vdir",
        isDir: true,
        uploaded: null,
        etag: null,
      })
    })

    it("400 when path is a file, 404 for a missing folder, 200 for an empty marker folder", async () => {
      await seedLegacyToken(API_KEY)
      await putFile("plain.txt")
      await putDir("empty")
      const file = await list("?path=plain.txt")
      expect(file.status).toBe(400)
      expect(await file.text()).toContain("/api/download")
      const missing = await list("?path=ghost")
      expect(missing.status).toBe(404)
      expect(await missing.text()).toBe("目录不存在")
      expect(await items("?path=empty")).toEqual([])
    })

    it("keys are raw: a folder named a%2Fb lists that folder (decoded exactly once)", async () => {
      await seedLegacyToken(API_KEY)
      await putFile("a%2Fb/inside.txt")
      await putFile("a/b/other.txt")
      const found = await items(`?path=${encodeURIComponent("a%2Fb/")}`)
      expect(found.map((item) => item.key)).toEqual(["a%2Fb/inside.txt"])
    })

    it("exposes the v1 thumbnail digest and the logical mtime", async () => {
      await seedLegacyToken(API_KEY)
      await putFile("p.jpg", "x", {
        httpMetadata: { contentType: "image/jpeg" },
        customMetadata: {
          [META.thumbnail]: "b".repeat(40),
          [META.mtime]: "1700000000000",
        },
      })
      const [item] = await items("?path=")
      expect(item).toMatchObject({
        contentType: "image/jpeg",
        thumbnail: "b".repeat(40),
        mtime: "2023-11-14T22:13:20.000Z",
      })
    })
  })

  describe("paging", () => {
    it("limit gives nextCursor; following it returns the rest exactly once", async () => {
      await seedLegacyToken(API_KEY)
      for (const n of [1, 2, 3, 4, 5]) await putFile(`bulk/f${n}.txt`)
      const page1 = (await (
        await list("?path=bulk&limit=2")
      ).json()) as ListResponse
      expect(page1.items.map((item) => item.name)).toEqual(["f1.txt", "f2.txt"])
      const page2 = (await (
        await list(
          `?path=bulk&limit=2&cursor=${encodeURIComponent(page1.nextCursor!)}`
        )
      ).json()) as ListResponse
      expect(page2.items.map((item) => item.name)).toEqual(["f3.txt", "f4.txt"])
      const page3 = (await (
        await list(
          `?path=bulk&limit=2&cursor=${encodeURIComponent(page2.nextCursor!)}`
        )
      ).json()) as ListResponse
      expect(page3.items.map((item) => item.name)).toEqual(["f5.txt"])
      expect(page3.nextCursor).toBeUndefined()
    })

    it("without limit aggregates every page", async () => {
      await seedLegacyToken(API_KEY)
      for (let i = 1; i <= 7; i++) await putFile(`f${i}.txt`)
      const body = (await (await list("")).json()) as ListResponse
      expect(body.items).toHaveLength(7)
      expect(body.nextCursor).toBeUndefined()
    })
  })

  describe("media=1", () => {
    it("merges photo-index entries whose etag still matches", async () => {
      await seedLegacyToken(API_KEY)
      await putFile("album/a.jpg", "A", {
        httpMetadata: { contentType: "image/jpeg" },
      })
      await putFile("album/b.jpg", "B", {
        httpMetadata: { contentType: "image/jpeg" },
      })
      const a = (await bucket().head("album/a.jpg"))!
      const index: PhotoIndexFile = {
        version: 1,
        dir: "album",
        updatedAt: new Date().toISOString(),
        entries: {
          "a.jpg": {
            etag: a.etag,
            w: 4032,
            h: 3024,
            taken: "2024-05-01T10:00:00.000Z",
          },
          "b.jpg": { etag: "stale", w: 1, h: 1 },
        },
      }
      await bucket().put(await photoIndexKey("album"), JSON.stringify(index))
      const [first, second] = await items("?path=album&media=1")
      expect(first!.media).toEqual({
        w: 4032,
        h: 3024,
        taken: "2024-05-01T10:00:00.000Z",
      })
      expect(second!.media).toBeUndefined()
      expect((await items("?path=album"))[0]!.media).toBeUndefined()
      expect(index.entries).toBeDefined()
      expect(R2_KEYS.photoIndex).toBe("_$flaredrive$/photo-index/")
    })
  })
})

describe("GET /api/stat", () => {
  useFreshState()

  it("file: kind/size/etag/uploaded/contentType", async () => {
    await seedLegacyToken(API_KEY)
    await putFile("docs/a.txt", "AAA")
    const res = await call("/api/stat?path=docs/a.txt", { headers: key })
    expect(res.status).toBe(200)
    const body = (await res.json()) as Record<string, unknown>
    expect(body).toMatchObject({
      key: "docs/a.txt",
      kind: "file",
      size: 3,
      contentType: "text/plain",
    })
    expect(body.etag).toMatch(/^"[0-9a-f]{32}"$/)
  })

  it("directory marker vs prefix-only directory", async () => {
    await seedLegacyToken(API_KEY)
    await putDir("docs")
    await putFile("vdir/inner.txt")
    expect(
      await (await call("/api/stat?path=docs/", { headers: key })).json()
    ).toEqual({ key: "docs", kind: "directory", marker: true })
    expect(
      await (await call("/api/stat?path=vdir", { headers: key })).json()
    ).toEqual({ key: "vdir", kind: "directory", marker: false })
  })

  it("404 missing, 400 missing path, 400 internal", async () => {
    await seedLegacyToken(API_KEY)
    const missing = await call("/api/stat?path=ghost", { headers: key })
    expect(missing.status).toBe(404)
    expect(await missing.text()).toBe("文件不存在")
    expect((await call("/api/stat", { headers: key })).status).toBe(400)
    const internal = await call("/api/stat?path=_$flaredrive$/apikeys", {
      headers: key,
    })
    expect(internal.status).toBe(400)
    expect(await internal.text()).toBe("禁止访问内部目录")
  })

  it("literal %XX names are not decoded twice", async () => {
    await seedLegacyToken(API_KEY)
    for (const name of [
      "Projects/%2e",
      "Projects/100%25 off.txt",
      "Projects/a%5cb.txt",
    ]) {
      await putFile(name, `literal ${name}`)
      const res = await call(`/api/stat?path=${encodeURIComponent(name)}`, {
        headers: key,
      })
      expect(res.status).toBe(200)
      expect(((await res.json()) as { key: string }).key).toBe(name)
    }
  })
})
