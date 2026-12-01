/**
 * Real client sequences: Obsidian Remotely Save (ported from legacy webdavObsidianSync.test.ts),
 * Windows Explorer's Win32* PROPPATCH, macOS Finder's chunked PUT and Nextcloud-style X-OC-Mtime.
 */
import { describe, expect, it } from "vitest"
import {
  bucket,
  call,
  ORIGIN,
  ownerBasic,
  useFreshState,
} from "../test/helpers"

const AUTH = ownerBasic()
const VAULT = "我的 笔记库"
const enc = (path: string) => path.split("/").map(encodeURIComponent).join("/")

function dav(
  method: string,
  path: string,
  headers: Record<string, string> = {},
  body?: BodyInit
) {
  return call(`/webdav/${enc(path)}`, {
    method,
    headers: { Authorization: AUTH, "Cache-Control": "no-cache", ...headers },
    body,
  })
}

interface Entry {
  href: string
  name: string
  lastmod: string
  length: string
  dir: boolean
}

async function propfind(path: string, depth: "0" | "1" | "infinity") {
  const res = await dav("PROPFIND", path, {
    Depth: depth,
    "Content-Type": "application/xml",
  })
  const xml = await res.text()
  const entries: Entry[] = [
    ...xml.matchAll(
      /<(?:[\w-]+:)?response>([\s\S]*?)<\/(?:[\w-]+:)?response>/g
    ),
  ].map(([, block]) => {
    const href = /<(?:[\w-]+:)?href>([^<]*)<\/(?:[\w-]+:)?href>/.exec(
      block!
    )![1]!
    return {
      href,
      name: decodeURIComponent(
        href.replace(/&apos;/g, "'").replace(/&amp;/g, "&")
      ),
      lastmod: /<(?:[\w-]+:)?getlastmodified>([^<]*)</.exec(block!)?.[1] ?? "",
      length: /<(?:[\w-]+:)?getcontentlength>([^<]*)</.exec(block!)?.[1] ?? "",
      dir: /<(?:[\w-]+:)?collection\s*\/>/.test(block!),
    }
  })
  return { status: res.status, entries }
}

/** The plugin's default walk: breadth-first Depth 1 from the vault root. */
async function walk() {
  const out: Array<Entry & { key: string }> = []
  let queue = [VAULT]
  while (queue.length > 0) {
    const next: string[] = []
    for (const folder of queue) {
      const { status, entries } = await propfind(folder, "1")
      expect(status).toBe(207)
      for (const entry of entries) {
        const rel = entry.name.replace(/^\/webdav\//, "").replace(/\/$/, "")
        if (rel === folder) continue
        out.push({ ...entry, key: rel.replace(`${VAULT}/`, "") })
        if (entry.dir) next.push(rel)
      }
    }
    queue = next
  }
  return out
}

describe("Obsidian Remotely Save", () => {
  useFreshState()

  it("init + connection check sequence", async () => {
    expect((await propfind(`${VAULT}/`, "0")).status).toBe(404)
    expect((await dav("MKCOL", `${VAULT}/`)).status).toBe(201)
    expect((await propfind(`${VAULT}/`, "0")).status).toBe(207)
    expect((await dav("OPTIONS", `${VAULT}/`)).headers.get("DAV")).toContain(
      "1"
    )
    const folder = `${VAULT}/rs-test-folder-abc/`
    const file = `${folder}rs-test-file-abc`
    expect((await dav("MKCOL", folder)).status).toBe(201)
    expect(
      (
        await dav(
          "PUT",
          file,
          { "Content-Type": "application/octet-stream" },
          new Uint8Array(100)
        )
      ).status
    ).toBe(201)
    expect(
      (
        await dav(
          "PUT",
          file,
          { "Content-Type": "application/octet-stream" },
          new Uint8Array(200).fill(7)
        )
      ).status
    ).toBe(204)
    expect((await propfind(file, "0")).entries[0]!.length).toBe("200")
    const got = new Uint8Array(await (await dav("GET", file)).arrayBuffer())
    expect(got.length).toBe(200)
    expect(got[199]).toBe(7)
    expect((await dav("DELETE", file)).status).toBe(204)
    expect((await dav("DELETE", folder)).status).toBe(204)
    expect((await propfind(folder, "0")).status).toBe(404)
  })

  it("names with CJK, spaces and specials round-trip through a Depth 1 walk", async () => {
    await dav("MKCOL", `${VAULT}/`)
    for (const dir of ["日记", "日记/2026", "附件", "空目录", "special"]) {
      expect((await dav("MKCOL", `${VAULT}/${dir}/`)).status).toBe(201)
    }
    const files: Record<string, string> = {
      "欢迎.md": "# 欢迎",
      "日记/2026/10月 第1周.md": "周一",
      "附件/截图 1.png": "png-bytes",
      "附件/论文 (final).pdf": "%PDF-1.4",
      "special/a+b & c's 100% #1.md": "special",
      "emoji 🎉 笔记.md": "emoji",
    }
    for (const [key, content] of Object.entries(files)) {
      expect(
        (
          await dav(
            "PUT",
            `${VAULT}/${key}`,
            { "Content-Type": "application/octet-stream" },
            content
          )
        ).status
      ).toBe(201)
    }
    const listed = await walk()
    expect(
      listed.map((entry) => (entry.dir ? `${entry.key}/` : entry.key)).sort()
    ).toEqual(
      [
        "欢迎.md",
        "日记/",
        "日记/2026/",
        "日记/2026/10月 第1周.md",
        "附件/",
        "附件/截图 1.png",
        "附件/论文 (final).pdf",
        "空目录/",
        "special/",
        "special/a+b & c's 100% #1.md",
        "emoji 🎉 笔记.md",
      ].sort()
    )
    for (const entry of listed) {
      expect(entry.href).not.toMatch(/[^\x21-\x7e]/)
      expect(entry.href).not.toMatch(/#|%(?![0-9A-F]{2})/)
      expect(entry.href.endsWith("/")).toBe(entry.dir)
    }
    const infinity = await propfind(VAULT, "infinity")
    expect(infinity.entries.length - 1).toBe(listed.length)
    expect(
      (await bucket().head(`${VAULT}/附件/截图 1.png`))?.httpMetadata
        ?.contentType
    ).toBe("image/png")
    for (const [key, content] of Object.entries(files)) {
      expect(await (await dav("GET", `${VAULT}/${key}`)).text()).toBe(content)
    }
  })

  it("file mtime/size stay stable across listings", async () => {
    await dav("MKCOL", `${VAULT}/`)
    await dav("PUT", `${VAULT}/a.md`, {}, "a")
    const files = (list: Array<Entry & { key: string }>) =>
      list
        .filter((entry) => !entry.dir)
        .map((entry) => [entry.key, entry.lastmod, entry.length])
    const first = files(await walk())
    await new Promise((resolve) => setTimeout(resolve, 1100))
    expect(files(await walk())).toEqual(first)
  })

  it("rename via MOVE with an encoded absolute Destination", async () => {
    await dav("MKCOL", `${VAULT}/`)
    await dav("MKCOL", `${VAULT}/附件/`)
    await dav("PUT", `${VAULT}/新 名字.md`, {}, "body")
    expect((await dav("DELETE", `${VAULT}/不存在.md`)).status).toBe(404)
    const move = await dav("MOVE", `${VAULT}/新 名字.md`, {
      Destination: `${ORIGIN}/webdav/${enc(`${VAULT}/附件/移动后 (1).md`)}`,
    })
    expect(move.status).toBe(201)
    expect(
      await (await bucket().get(`${VAULT}/附件/移动后 (1).md`))?.text()
    ).toBe("body")
  })

  it("trailing-slash variants behave as the plugin expects", async () => {
    await dav("MKCOL", `${VAULT}/`)
    expect((await propfind(VAULT, "1")).status).toBe(207)
    expect((await propfind(`${VAULT}/`, "1")).status).toBe(207)
    expect((await dav("MKCOL", `${VAULT}/sub`)).status).toBe(201)
    expect((await dav("MKCOL", `${VAULT}/sub/`)).status).toBe(405)
    expect((await dav("PUT", `${VAULT}/missing/a.md`, {}, "x")).status).toBe(
      409
    )
    expect((await dav("PUT", `${VAULT}/a.md/`, {}, "x")).status).toBe(405)
  })
})

describe("Windows, Finder and Nextcloud-style clients", () => {
  useFreshState()

  const WIN32 = (time: string) => `<?xml version="1.0" encoding="utf-8"?>
<D:propertyupdate xmlns:D="DAV:" xmlns:Z="urn:schemas-microsoft-com:"><D:set><D:prop>
<Z:Win32CreationTime>${time}</Z:Win32CreationTime><Z:Win32LastModifiedTime>${time}</Z:Win32LastModifiedTime>
<Z:Win32FileAttributes>00000020</Z:Win32FileAttributes></D:prop></D:set></D:propertyupdate>`

  it("Windows Explorer: PUT then Win32 PROPPATCH keeps getlastmodified and round-trips the props", async () => {
    expect((await dav("PUT", "report.docx", {}, "word bytes")).status).toBe(201)
    const before = (await propfind("report.docx", "0")).entries[0]!.lastmod
    await new Promise((resolve) => setTimeout(resolve, 1100))
    const patch = await dav(
      "PROPPATCH",
      "report.docx",
      { "Content-Type": "text/xml" },
      WIN32("Fri, 06 Nov 2026 10:00:00 GMT")
    )
    expect(patch.status).toBe(207)
    expect(await patch.text()).toContain("HTTP/1.1 200 OK")
    const after = await (
      await dav("PROPFIND", "report.docx", { Depth: "0" })
    ).text()
    expect(after).toContain(
      '<Z:Win32FileAttributes xmlns:Z="urn:schemas-microsoft-com:">00000020</Z:Win32FileAttributes>'
    )
    expect((await propfind("report.docx", "0")).entries[0]!.lastmod).toBe(
      before
    )
    expect(await (await dav("GET", "report.docx")).text()).toBe("word bytes")
  })

  it("protected properties fail the whole PROPPATCH (403 + 424) and change nothing", async () => {
    await dav("PUT", "a.txt", {}, "x")
    const body = `<?xml version="1.0"?><D:propertyupdate xmlns:D="DAV:" xmlns:Z="urn:x"><D:set><D:prop>
<D:lockdiscovery>x</D:lockdiscovery><Z:color>red</Z:color></D:prop></D:set></D:propertyupdate>`
    const xml = await (await dav("PROPPATCH", "a.txt", {}, body)).text()
    expect(xml).toContain("HTTP/1.1 403 Forbidden")
    expect(xml).toContain("HTTP/1.1 424 Failed Dependency")
    expect(
      await (await dav("PROPFIND", "a.txt", { Depth: "0" })).text()
    ).not.toContain(">red</Z:color>")
  })

  it("Finder: chunked PUT with X-Expected-Entity-Length streams into R2", async () => {
    const payload = new TextEncoder().encode("finder bytes ".repeat(1000))
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(payload.slice(0, 5000))
        controller.enqueue(payload.slice(5000))
        controller.close()
      },
    })
    const res = await call("/webdav/finder.txt", {
      method: "PUT",
      headers: {
        Authorization: AUTH,
        "X-Expected-Entity-Length": String(payload.byteLength),
      },
      body,
      // @ts-expect-error -- workerd needs duplex for streamed request bodies
      duplex: "half",
    })
    expect(res.status).toBe(201)
    expect((await bucket().head("finder.txt"))?.size).toBe(payload.byteLength)
  })

  it("Finder: LOCK → PUT → UNLOCK keeps the logical mtime model and the lock until UNLOCK", async () => {
    await dav("PUT", "doc.pages", {}, "v1")
    const lock = await dav(
      "LOCK",
      "doc.pages",
      { "Content-Type": "text/xml", Timeout: "Second-600" },
      '<?xml version="1.0"?><D:lockinfo xmlns:D="DAV:"><D:lockscope><D:exclusive/></D:lockscope><D:locktype><D:write/></D:locktype></D:lockinfo>'
    )
    const token = lock.headers.get("Lock-Token")!
    expect(
      (await dav("PUT", "doc.pages", { If: `(${token})` }, "v2")).status
    ).toBe(204)
    expect(
      (await dav("UNLOCK", "doc.pages", { "Lock-Token": token })).status
    ).toBe(204)
    expect(await (await dav("GET", "doc.pages")).text()).toBe("v2")
  })

  it("X-OC-Mtime sets getlastmodified and is acknowledged", async () => {
    const res = await dav(
      "PUT",
      "photo.jpg",
      { "X-OC-Mtime": "1700000000" },
      "jpeg"
    )
    expect(res.status).toBe(201)
    expect(res.headers.get("X-OC-MTime")).toBe("accepted")
    expect((await propfind("photo.jpg", "0")).entries[0]!.lastmod).toBe(
      new Date(1_700_000_000_000).toUTCString()
    )
    expect((await dav("GET", "photo.jpg")).headers.get("Last-Modified")).toBe(
      new Date(1_700_000_000_000).toUTCString()
    )
  })

  it("an overwrite without X-OC-Mtime drops the old logical mtime", async () => {
    await dav("PUT", "photo.jpg", { "X-OC-Mtime": "1700000000" }, "jpeg")
    await dav("PUT", "photo.jpg", {}, "new jpeg")
    expect((await propfind("photo.jpg", "0")).entries[0]!.lastmod).not.toBe(
      new Date(1_700_000_000_000).toUTCString()
    )
  })
})
