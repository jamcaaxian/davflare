import { env } from "cloudflare:workers"
import { describe, expect, it, vi } from "vitest"
import { META, R2_KEYS } from "@shared/constants"
import {
  backupEntry,
  conflictBackupKey,
  searchObjects,
} from "../services/files"
import {
  bucket,
  call,
  createToken,
  ownerBasic,
  putDir,
  putFile,
  useFreshState,
} from "../test/helpers"

const AUTH = { Authorization: ownerBasic() }
const post = (path: string, json?: unknown) =>
  call(path, { method: "POST", json, headers: AUTH })
const exists = async (key: string) => (await env.BUCKET.head(key)) !== null

describe("GET /api/download", () => {
  useFreshState()

  it("streams the file with legacy headers and a UTF-8 file name", async () => {
    await putFile("docs/年度报告.txt", "hello world", {
      httpMetadata: { contentType: "text/plain" },
    })
    const res = await call(
      `/api/download?path=${encodeURIComponent("docs/年度报告.txt")}`,
      { headers: AUTH }
    )
    expect(res.status).toBe(200)
    expect(res.headers.get("Content-Type")).toBe("text/plain; charset=utf-8")
    expect(res.headers.get("Content-Disposition")).toContain(
      "filename*=UTF-8''%E5%B9%B4%E5%BA%A6%E6%8A%A5%E5%91%8A.txt"
    )
    expect(res.headers.get("Accept-Ranges")).toBe("bytes")
    expect(res.headers.get("Content-Length")).toBe("11")
    expect(res.headers.get("ETag")).toBeTruthy()
    expect(await res.text()).toBe("hello world")
  })

  it("answers ranges with 206 and falls back to 200 for invalid ones", async () => {
    await putFile("r.bin", "0123456789")
    const offset = await call("/api/download?path=r.bin", {
      headers: { ...AUTH, Range: "bytes=2-5" },
    })
    expect(offset.status).toBe(206)
    expect(offset.headers.get("Content-Range")).toBe("bytes 2-5/10")
    expect(await offset.text()).toBe("2345")
    const suffix = await call("/api/download?path=r.bin", {
      headers: { ...AUTH, Range: "bytes=-3" },
    })
    expect(suffix.status).toBe(206)
    expect(await suffix.text()).toBe("789")
    for (const header of [
      "bytes=oops",
      "bytes=0-1,4-5",
      "bytes=50-",
      "bytes=5-2",
    ]) {
      const res = await call("/api/download?path=r.bin", {
        headers: { ...AUTH, Range: header },
      })
      expect(res.status).toBe(200)
      expect(await res.text()).toBe("0123456789")
    }
  })

  it("refuses folders and validates the path", async () => {
    await putDir("marker")
    await putFile("virtual/x.txt")
    for (const path of ["marker", "virtual", "marker/"]) {
      const res = await call(`/api/download?path=${path}`, { headers: AUTH })
      expect(res.status).toBe(400)
      expect(await res.text()).toBe("不能下载目录，请逐个文件下载")
    }
    expect((await call("/api/download?path=", { headers: AUTH })).status).toBe(
      400
    )
    expect(
      (
        await call("/api/download?path=_$flaredrive$/config.json", {
          headers: AUTH,
        })
      ).status
    ).toBe(400)
    expect(
      (await call("/api/download?path=nope.txt", { headers: AUTH })).status
    ).toBe(404)
    expect((await call("/api/download?path=x")).status).toBe(401)
  })
})

describe("POST /api/mkdir", () => {
  useFreshState()

  it("creates folders with parents from a JSON body, X-File-Path or the query", async () => {
    const res = await post("/api/mkdir", { path: "a/b/c" })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ key: "a/b/c", created: true })
    expect(await exists("a")).toBe(true)
    expect(
      (
        await call("/api/mkdir", {
          method: "POST",
          headers: { ...AUTH, "X-File-Path": "h/x" },
        })
      ).status
    ).toBe(201)
    expect(
      (await call("/api/mkdir?path=q/x", { method: "POST", headers: AUTH }))
        .status
    ).toBe(201)
  })

  it("reports existing folders and refuses files", async () => {
    await putDir("d")
    await putFile("v/child.txt")
    await putFile("f.txt")
    expect(await (await post("/api/mkdir", { path: "d/" })).json()).toEqual({
      key: "d",
      created: false,
      existed: "directory",
    })
    expect(await (await post("/api/mkdir", { path: "v" })).json()).toEqual({
      key: "v",
      created: false,
      existed: "prefix",
    })
    expect((await post("/api/mkdir", { path: "f.txt" })).status).toBe(409)
  })

  it("rejects missing, traversal and internal paths", async () => {
    expect((await post("/api/mkdir", {})).status).toBe(400)
    expect((await post("/api/mkdir", { path: "../escape" })).status).toBe(400)
    expect(
      (await post("/api/mkdir", { path: "_$flaredrive$/evil" })).status
    ).toBe(400)
    const broken = await call("/api/mkdir", {
      method: "POST",
      body: "{",
      headers: { ...AUTH, "Content-Type": "application/json" },
    })
    expect(broken.status).toBe(400)
  })
})

describe("POST /api/rename and /api/copy", () => {
  useFreshState()

  it("renames files, creating target parents and keeping metadata", async () => {
    await putFile("src/a.txt", "A", { customMetadata: { [META.mtime]: "123" } })
    const res = await post("/api/rename", {
      from: "src/a.txt",
      to: "dest/deep/b.txt",
    })
    expect(await res.json()).toEqual({
      from: "src/a.txt",
      to: "dest/deep/b.txt",
    })
    expect(await exists("src/a.txt")).toBe(false)
    expect(
      (await env.BUCKET.head("dest/deep/b.txt"))?.customMetadata?.[META.mtime]
    ).toBe("123")
    expect(await exists("dest/deep")).toBe(true)
  })

  it("handles existing targets like before", async () => {
    await putFile("a.txt", "A")
    await putFile("b.txt", "B")
    await putDir("dir")
    await putFile("virtual/x")
    expect(
      await (await post("/api/rename", { from: "a.txt", to: "b.txt" })).text()
    ).toBe("目标已存在")
    expect(
      (await post("/api/rename", { from: "a.txt", to: "dir" })).status
    ).toBe(409)
    expect(
      (await post("/api/rename", { from: "a.txt", to: "virtual" })).status
    ).toBe(409)
    expect(
      (await post("/api/rename?overwrite=1", { from: "a.txt", to: "b.txt" }))
        .status
    ).toBe(200)
    expect(await (await env.BUCKET.get("b.txt"))?.text()).toBe("A")
  })

  it("moves folders (with or without a marker) and refuses unsafe moves", async () => {
    await putDir("album")
    await putFile("album/1.jpg", "1")
    await putFile("album/sub/2.jpg", "2")
    await putFile("loose/3.jpg", "3")
    const moved = await post("/api/rename", {
      from: "album",
      to: "photos/album",
    })
    expect(await moved.json()).toEqual({
      from: "album",
      to: "photos/album",
      kind: "directory",
    })
    expect(await exists("photos/album/sub/2.jpg")).toBe(true)
    expect(await exists("album/1.jpg")).toBe(false)
    expect(await exists("album")).toBe(false)
    await post("/api/rename", { from: "loose", to: "tidy" })
    expect(await exists("tidy")).toBe(true) // virtual folder gains a marker
    expect(
      await (
        await post("/api/rename?overwrite=1", { from: "tidy", to: "x" })
      ).text()
    ).toBe("目录移动不支持 overwrite")
    expect(
      (await post("/api/rename", { from: "tidy", to: "tidy/inner" })).status
    ).toBe(400)
    expect(
      (await post("/api/rename", { from: "tidy", to: "photos" })).status
    ).toBe(409)
  })

  it("validates rename and copy input", async () => {
    await putFile("a.txt")
    expect(await (await post("/api/rename", { to: "b" })).text()).toBe(
      "缺少 from 参数"
    )
    expect(await (await post("/api/rename", { from: "a.txt" })).text()).toBe(
      "缺少 to 参数"
    )
    expect(
      await (await post("/api/rename", { from: "a.txt", to: "a.txt" })).text()
    ).toBe("from 与 to 不能相同")
    expect(
      (await post("/api/rename", { from: "a.txt", to: "_$flaredrive$/x" }))
        .status
    ).toBe(400)
    expect(
      (await post("/api/rename", { from: "missing", to: "b" })).status
    ).toBe(404)
    expect(
      (await post("/api/copy", { from: "a.txt", to: "a.txt/inner" })).status
    ).toBe(400)
    const broken = await call("/api/rename", {
      method: "POST",
      body: "{",
      headers: { ...AUTH, "Content-Type": "application/json" },
    })
    expect(await broken.text()).toBe("无法解析 JSON")
    expect(
      (
        await call("/api/rename?from=a.txt&to=q.txt", {
          method: "POST",
          headers: AUTH,
        })
      ).status
    ).toBe(200)
  })

  it("copies files only", async () => {
    await putFile("a.txt", "A", { httpMetadata: { contentType: "text/x-a" } })
    await putDir("d")
    expect(
      await (await post("/api/copy", { from: "a.txt", to: "c/a.txt" })).json()
    ).toEqual({ from: "a.txt", to: "c/a.txt", copied: true })
    expect((await env.BUCKET.head("c/a.txt"))?.httpMetadata?.contentType).toBe(
      "text/x-a"
    )
    expect(await exists("a.txt")).toBe(true)
    expect(
      (await post("/api/copy", { from: "a.txt", to: "c/a.txt" })).status
    ).toBe(409)
    expect(
      (
        await post("/api/copy", {
          from: "a.txt",
          to: "c/a.txt",
          overwrite: true,
        })
      ).status
    ).toBe(200)
    expect((await post("/api/copy", { from: "d", to: "e" })).status).toBe(400)
    expect((await post("/api/copy", { from: "missing", to: "e" })).status).toBe(
      404
    )
  })
})

describe("DELETE /api/delete", () => {
  useFreshState()
  const del = (query: string) =>
    call(`/api/delete?${query}`, { method: "DELETE", headers: AUTH })

  it("hard-deletes files and trees (with or without marker)", async () => {
    await putFile("a.txt")
    await putDir("d")
    await putFile("d/x/y.txt")
    await putFile("v/z.txt")
    expect(await (await del("path=a.txt")).json()).toEqual({
      key: "a.txt",
      deleted: true,
    })
    expect(await (await del("path=d/")).json()).toEqual({
      key: "d",
      deleted: true,
      kind: "directory",
    })
    expect(await exists("d/x/y.txt")).toBe(false)
    expect(await exists("d")).toBe(false)
    expect((await del("path=v")).status).toBe(200)
    expect(await exists("v/z.txt")).toBe(false)
  })

  it("soft-deletes into the trash and returns the trash key", async () => {
    await putFile("s/keep.txt", "k")
    await putFile("v/x.txt", "x")
    const res = await del("path=s/keep.txt&soft=1")
    const body = (await res.json()) as { trashKey: string }
    expect(body).toMatchObject({ key: "s/keep.txt", deleted: true, soft: true })
    expect(await exists(`${R2_KEYS.trash}${body.trashKey}.json`)).toBe(true)
    expect((await del("path=v&soft=1")).status).toBe(200)
    expect((await del("path=missing&soft=1")).status).toBe(404)
  })

  it("validates the path", async () => {
    expect((await del("path=missing.txt")).status).toBe(404)
    expect((await del("path=")).status).toBe(400)
    expect((await del("path=../x")).status).toBe(400)
    expect((await del("path=_$flaredrive$/config.json")).status).toBe(400)
  })
})

describe("POST /api/backup", () => {
  useFreshState()

  it("renames files to name.conflict-<UTC>.ext, then -2 on collision", async () => {
    vi.useFakeTimers({
      now: new Date("2026-01-02T03:04:05Z"),
      toFake: ["Date"],
    })
    try {
      await putFile("notes.txt", "1")
      expect(await (await post("/api/backup?path=notes.txt")).json()).toEqual({
        from: "notes.txt",
        to: "notes.conflict-20260102T030405.txt",
      })
      await putFile("notes.txt", "2")
      expect(
        await (await post("/api/backup", { path: "notes.txt" })).json()
      ).toEqual({
        from: "notes.txt",
        to: "notes.conflict-20260102T030405-2.txt",
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it("renames folders as a whole and falls back to a timestamp after 99 collisions", async () => {
    await putFile("dir/a.txt", "a")
    const now = new Date("2026-01-02T03:04:05Z")
    const base = "dir.conflict-20260102T030405"
    await putDir(base)
    for (let index = 2; index <= 99; index++) await putDir(`${base}-${index}`)
    const result = await backupEntry(env, "dir", now)
    expect(result.kind).toBe("directory")
    expect(result.to).toMatch(new RegExp(`^${base}-\\d{13}$`))
    expect(await exists(`${result.to}/a.txt`)).toBe(true)
    expect(conflictBackupKey("a/b.tar.gz", now)).toBe(
      "a/b.tar.conflict-20260102T030405.gz"
    )
  })

  it("validates the path", async () => {
    expect((await post("/api/backup")).status).toBe(400)
    expect((await post("/api/backup?path=missing")).status).toBe(404)
    expect((await post("/api/backup?path=_$flaredrive$/x")).status).toBe(400)
  })
})

describe("POST /api/counts", () => {
  useFreshState()

  it("counts direct children once each (marker and prefix fold)", async () => {
    await putFile("p/1.txt")
    await putFile("p/2.txt")
    await putDir("p/sub")
    await putFile("p/sub/deep.txt")
    await putFile("p/virtual/x.txt")
    const res = await post("/api/counts", {
      paths: ["p", "missing", "../bad", "_$flaredrive$"],
    })
    expect(await res.json()).toEqual({ counts: { p: 4, missing: 0 } })
  })

  it("is owner-only and caps the request", async () => {
    const { key } = await createToken({ name: "t" })
    expect(
      (
        await call("/api/counts", {
          method: "POST",
          json: { paths: ["x"] },
          headers: { Authorization: `Bearer ${key}` },
        })
      ).status
    ).toBe(401)
    expect(
      (await call("/api/counts", { method: "POST", json: { paths: ["x"] } }))
        .status
    ).toBe(401)
    expect(
      (
        await call("/api/counts", {
          method: "POST",
          body: "{",
          headers: { ...AUTH, "Content-Type": "application/json" },
        })
      ).status
    ).toBe(400)
    const many = await post("/api/counts", {
      paths: Array.from({ length: 150 }, (_, i) => `d${i}`),
    })
    expect(
      Object.keys(((await many.json()) as { counts: object }).counts)
    ).toHaveLength(100)
    expect(await (await post("/api/counts", { paths: "nope" })).json()).toEqual(
      { counts: {} }
    )
  })
})

describe("GET /api/search", () => {
  useFreshState()
  const search = (query: string, headers: Record<string, string> = AUTH) =>
    call(`/api/search?${query}`, { headers })

  it("matches keys case-insensitively, skips internal keys, and supports name modes", async () => {
    await putFile("Photos/Beach.JPG")
    await putFile("photos-archive/readme.txt")
    await putFile("docs/beach-notes.md")
    await putFile(`${R2_KEYS.trash}123-x/beach.jpg`)
    const contains = (await (await search("q=beach")).json()) as {
      items: Array<{ key: string }>
      hasMore: boolean
    }
    expect(contains.items.map((item) => item.key).sort()).toEqual([
      "Photos/Beach.JPG",
      "docs/beach-notes.md",
    ])
    expect(contains.hasMore).toBe(false)
    const byFolder = (await (await search("q=photos")).json()) as {
      items: Array<{ key: string }>
    }
    expect(byFolder.items).toHaveLength(2)
    const filename = (await (
      await search("q=photos&match=filename")
    ).json()) as { items: unknown[] }
    expect(filename.items).toHaveLength(0)
    const exact = (await (await search("q=beach.jpg&match=name")).json()) as {
      items: Array<{ key: string }>
    }
    expect(exact.items.map((item) => item.key)).toEqual(["Photos/Beach.JPG"])
    const head = await bucket().head("Photos/Beach.JPG")
    expect((exact.items[0] as { etag?: string }).etag).toBe(head?.httpEtag)
    expect(await (await search("q=")).json()).toEqual({
      items: [],
      hasMore: false,
    })
    expect((await search("q=x", {})).status).toBe(401)
  })

  it("pages with an exact limit and a resumable cursor", async () => {
    for (let index = 0; index < 7; index++)
      await putFile(`many/file-${index}.txt`)
    const seen: string[] = []
    let cursor: string | undefined
    for (let page = 0; page < 5; page++) {
      const res = await search(
        `q=file-&limit=3${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`
      )
      const body = (await res.json()) as {
        items: Array<{ key: string }>
        hasMore: boolean
        nextCursor?: string
      }
      expect(body.items.length).toBeLessThanOrEqual(3)
      seen.push(...body.items.map((item) => item.key))
      if (!body.hasMore) break
      cursor = body.nextCursor
    }
    expect(new Set(seen).size).toBe(7)
    expect(seen).toHaveLength(7)
  })

  it("scans across the internal range without reading it page by page", async () => {
    await putFile("A-first.txt")
    await putFile("zz-last.txt")
    const internal = Array.from(
      { length: 1200 },
      (_, index) =>
        `${R2_KEYS.thumbnailsV1}${String(index).padStart(5, "0")}.png`
    )
    for (let index = 0; index < internal.length; index += 100) {
      await Promise.all(
        internal.slice(index, index + 100).map((key) => env.BUCKET.put(key, ""))
      )
    }
    const result = await searchObjects(env, {
      query: ".txt",
      limit: 10,
      prefix: "",
      match: "contains",
    })
    expect(result.items.map((item) => item.key)).toEqual([
      "A-first.txt",
      "zz-last.txt",
    ])
  })

  it("confines prefixes, including to a token's root", async () => {
    await putFile("cam/a.jpg")
    await putFile("camera-roll/b.jpg")
    await putFile("other/c.jpg")
    const scoped = (await (await search("q=.jpg&prefix=cam/")).json()) as {
      items: Array<{ key: string }>
    }
    expect(scoped.items.map((item) => item.key)).toEqual(["cam/a.jpg"])
    expect(await (await search("q=x&prefix=_$flaredrive$/")).json()).toEqual({
      items: [],
      hasMore: false,
    })
    const { key } = await createToken({ name: "cam", root: "cam" })
    const bearer = { Authorization: `Bearer ${key}` }
    const rooted = (await (await search("q=.jpg", bearer)).json()) as {
      items: Array<{ key: string }>
    }
    expect(rooted.items.map((item) => item.key)).toEqual(["cam/a.jpg"])
    expect((await search("q=.jpg&prefix=other/", bearer)).status).toBe(403)
  })
})

describe("query paths are decoded exactly once", () => {
  useFreshState()

  it("targets literal %XX names instead of the decoded path", async () => {
    await putFile("pct/keep.txt", "keep")
    await putFile("pct/%2e", "dot")
    expect(
      (
        await call("/api/delete?path=pct/%252e&soft=1", {
          method: "DELETE",
          headers: AUTH,
        })
      ).status
    ).toBe(200)
    expect(await exists("pct/keep.txt")).toBe(true)
    expect(await exists("pct/%2e")).toBe(false)
    await putFile("dl/%2e%2e.txt", "x")
    expect(
      (await call("/api/download?path=dl/%252e%252e.txt", { headers: AUTH }))
        .status
    ).toBe(200)
    expect((await post("/api/mkdir", { path: "lit/%2e%2e" })).status).toBe(201)
    expect(await exists("lit/%2e%2e")).toBe(true)
  })
})
