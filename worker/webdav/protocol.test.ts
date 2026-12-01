/**
 * WebDAV protocol, ported from legacy/src/app/__tests__/webdavProtocol.test.ts and driven through the
 * real worker entry (SELF.fetch). DELETE now moves into the trash (docs/architecture.md §3.7).
 */
import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { R2_KEYS } from "@shared/constants"
import {
  bucket,
  call,
  ORIGIN,
  ownerBasic,
  putDir,
  putFile,
  useFreshState,
} from "../test/helpers"
import { handleWebdavRequest } from "./index"

const AUTH = ownerBasic()

function dav(
  path: string,
  method: string,
  headers: Record<string, string> = {},
  body?: BodyInit
) {
  return call(`/webdav${path}`, {
    method,
    headers: { Authorization: AUTH, ...headers },
    body,
  })
}

async function text(key: string): Promise<string | null> {
  const object = await bucket().get(key)
  return object ? object.text() : null
}

const has = async (key: string) => (await bucket().head(key)) !== null

const LOCK_BODY =
  '<?xml version="1.0" encoding="utf-8"?><D:lockinfo xmlns:D="DAV:"><D:lockscope><D:exclusive/></D:lockscope><D:locktype><D:write/></D:locktype><D:owner>tester</D:owner></D:lockinfo>'
const SHARED_LOCK_BODY =
  '<?xml version="1.0" encoding="utf-8"?><D:lockinfo xmlns:D="DAV:"><D:lockscope><D:shared/></D:lockscope><D:locktype><D:write/></D:locktype></D:lockinfo>'

async function lockFile(
  key: string,
  depth: "0" | "infinity" = "0"
): Promise<string> {
  if (!(await has(key))) await putFile(key, "locked")
  const res = await dav(`/${key}`, "LOCK", {
    Depth: depth,
    "Content-Type": "application/xml",
  })
  expect(res.status).toBe(201)
  const token = (res.headers.get("Lock-Token") ?? "")
    .replace(/^<urn:uuid:/, "")
    .replace(/>$/, "")
  expect(token).not.toBe("")
  return token
}

describe("webdav: OPTIONS, redirect, auth", () => {
  useFreshState()

  it("OPTIONS answers DAV and Allow without auth", async () => {
    const res = await call("/webdav/", { method: "OPTIONS" })
    expect(res.status).toBe(200)
    expect(res.headers.get("DAV")).toBe("1, 2")
    for (const method of [
      "OPTIONS",
      "PROPFIND",
      "MKCOL",
      "GET",
      "PUT",
      "DELETE",
      "COPY",
      "MOVE",
      "LOCK",
      "UNLOCK",
    ]) {
      expect(res.headers.get("Allow")).toContain(method)
    }
  })

  it("CORS preflight allows Cache-Control for Obsidian Remotely Save", async () => {
    for (const origin of ["app://obsidian.md", "capacitor://localhost"]) {
      const res = await call("/webdav/vault/", {
        method: "OPTIONS",
        headers: {
          Origin: origin,
          "Access-Control-Request-Method": "PROPFIND",
        },
      })
      expect(res.status).toBe(200)
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe(origin)
      const allowed = (
        res.headers.get("Access-Control-Allow-Headers") ?? ""
      ).split(/,\s*/)
      for (const name of [
        "authorization",
        "cache-control",
        "content-type",
        "depth",
        "destination",
        "overwrite",
      ]) {
        expect(allowed).toContain(name)
      }
    }
  })

  it("redirects /webdav to /webdav/ with 307", async () => {
    const res = await call("/webdav", { redirect: "manual" })
    expect(res.status).toBe(307)
    expect(res.headers.get("Location")).toBe(`${ORIGIN}/webdav/`)
  })

  it("asks for credentials with the legacy realm", async () => {
    await putFile("a.txt", "x")
    const anonymous = await call("/webdav/a.txt")
    expect(anonymous.status).toBe(401)
    expect(anonymous.headers.get("WWW-Authenticate")).toBe(
      'Basic realm="WebDAV"'
    )
    const wrong = await call("/webdav/a.txt", {
      headers: { Authorization: `Basic ${btoa("admin:nope")}` },
    })
    expect(wrong.status).toBe(401)
    expect(anonymous.headers.get("Access-Control-Allow-Origin")).toBe("*")
  })

  it("fails closed with 403 when owner credentials are not configured", async () => {
    const request = new Request(`${ORIGIN}/webdav/a.txt`, {
      headers: { Authorization: AUTH },
    })
    const res = await handleWebdavRequest(
      request,
      { ...env, WEBDAV_USERNAME: "", WEBDAV_PASSWORD: "" },
      { kind: "public" }
    )
    expect(res.status).toBe(403)
    expect(await res.text()).toBe("WebDAV protocol is not enabled")
  })

  it("WEBDAV_PUBLIC_READ=1 lets reads through but not writes", async () => {
    await putFile("a.txt", "x")
    const publicEnv = { ...env, WEBDAV_PUBLIC_READ: "1" }
    const read = await handleWebdavRequest(
      new Request(`${ORIGIN}/webdav/a.txt`),
      publicEnv,
      { kind: "public" }
    )
    expect(read.status).toBe(200)
    const write = await handleWebdavRequest(
      new Request(`${ORIGIN}/webdav/b.txt`, { method: "PUT", body: "y" }),
      publicEnv,
      { kind: "public" }
    )
    expect(write.status).toBe(401)
  })

  it("unknown methods are 405 with Allow and DAV", async () => {
    const res = await dav("/a.txt", "REPORT")
    expect(res.status).toBe(405)
    expect(res.headers.get("Allow")).toContain("PROPFIND")
    expect(res.headers.get("DAV")).toBe("1, 2")
  })
})

describe("webdav: PROPFIND", () => {
  useFreshState()

  it("Depth 1 on the root lists direct children only, with the d: prefix", async () => {
    await putDir("docs")
    await putFile("docs/a.txt", "A")
    await putFile("root.txt", "R")
    const res = await dav("/", "PROPFIND", { Depth: "1" })
    expect(res.status).toBe(207)
    expect(res.headers.get("Content-Type")).toContain("application/xml")
    const xml = await res.text()
    expect(xml).toContain(
      '<d:multistatus xmlns:d="DAV:" xmlns:fd="flaredrive">'
    )
    expect(xml).toContain("<d:href>/webdav/</d:href>")
    expect(xml).toContain("<d:href>/webdav/docs/</d:href>")
    expect(xml).toContain("<d:href>/webdav/root.txt</d:href>")
    expect(xml).not.toContain("docs/a.txt")
  })

  it("Depth 1 on a folder lists files with metadata", async () => {
    await putFile("docs/a.txt", "A")
    const xml = await (await dav("/docs/", "PROPFIND", { Depth: "1" })).text()
    expect(xml).toContain("<d:href>/webdav/docs/</d:href>")
    expect(xml).toContain("<d:href>/webdav/docs/a.txt</d:href>")
    expect(xml).toContain("<d:getcontentlength>1</d:getcontentlength>")
    expect(xml).toContain("<d:getcontenttype>text/plain</d:getcontenttype>")
  })

  it("Depth infinity lists grandchildren and implied folders", async () => {
    await putFile("docs/deep/a.txt", "A")
    const xml = await (await dav("/", "PROPFIND", { Depth: "infinity" })).text()
    expect(xml).toContain("<d:href>/webdav/docs/</d:href>")
    expect(xml).toContain("<d:href>/webdav/docs/deep/</d:href>")
    expect(xml).toContain("<d:href>/webdav/docs/deep/a.txt</d:href>")
  })

  it("Depth 0 on a file returns only itself with a Content-Length", async () => {
    await putFile("a.txt", "A")
    const res = await dav("/a.txt", "PROPFIND", { Depth: "0" })
    expect(res.status).toBe(207)
    expect(Number(res.headers.get("Content-Length"))).toBeGreaterThan(0)
    expect(await res.text()).toContain("<d:href>/webdav/a.txt</d:href>")
  })

  it("404 for a missing resource; virtual folders still answer", async () => {
    expect((await dav("/ghost.txt", "PROPFIND")).status).toBe(404)
    await putFile("vdir/inner.txt", "i")
    const xml = await (await dav("/vdir/", "PROPFIND", { Depth: "1" })).text()
    expect(xml).toContain("<d:href>/webdav/vdir/</d:href>")
    expect(xml).toContain("<d:href>/webdav/vdir/inner.txt</d:href>")
  })

  it("rejects a bad Depth and malformed XML with 400", async () => {
    await putDir("docs")
    expect((await dav("/docs/", "PROPFIND", { Depth: "2" })).status).toBe(400)
    expect((await dav("/", "PROPFIND", {}, "<propfind><broken")).status).toBe(
      400
    )
  })

  it("prop mode puts unknown properties in a 404 propstat", async () => {
    await putFile("a.txt", "A")
    const xml = await (
      await dav(
        "/a.txt",
        "PROPFIND",
        { "Content-Type": "application/xml" },
        '<?xml version="1.0"?><propfind xmlns="DAV:"><prop><getcontentlength/><quota-used/></prop></propfind>'
      )
    ).text()
    expect(xml).toContain("HTTP/1.1 200 OK")
    expect(xml).toContain("HTTP/1.1 404 Not Found")
    expect(xml).toContain("<d:getcontentlength>1</d:getcontentlength>")
  })

  it("hides the internal prefix even from the owner", async () => {
    await putFile(`${R2_KEYS.trash}x.json`, "{}")
    expect((await dav("/_$flaredrive$/trash/x.json", "PROPFIND")).status).toBe(
      404
    )
    const xml = await (await dav("/", "PROPFIND", { Depth: "1" })).text()
    expect(xml).not.toContain("flaredrive$")
  })
})

describe("webdav: MKCOL", () => {
  useFreshState()

  it("creates a marker with 201 + Location", async () => {
    const res = await dav("/newdir", "MKCOL")
    expect(res.status).toBe(201)
    expect(res.headers.get("Location")).toBe("/webdav/newdir/")
    expect((await bucket().head("newdir"))?.httpMetadata?.contentType).toBe(
      "application/x-directory"
    )
  })

  it("405 when anything exists there — including a prefix-only folder", async () => {
    await putFile("taken.txt", "x")
    expect((await dav("/taken.txt", "MKCOL")).status).toBe(405)
    await putFile("virtual/child.txt", "x")
    expect((await dav("/virtual/", "MKCOL")).status).toBe(405)
  })

  it("415 with a body, 409 without a parent", async () => {
    expect((await dav("/d", "MKCOL", {}, "unexpected")).status).toBe(415)
    expect((await dav("/ghost/child", "MKCOL")).status).toBe(409)
  })
})

describe("webdav: GET / HEAD", () => {
  useFreshState()

  it("active stored types never execute on the drive origin", async () => {
    const files: Array<[string, string]> = [
      ["evil.html", "text/html"],
      ["evil.svg", "image/svg+xml"],
      ["blob.bin", "application/octet-stream"],
      ["note.txt", "text/plain"],
      ["pic.png", "image/png"],
      ["doc.pdf", "application/pdf"],
      ["clip.mp4", "video/mp4"],
    ]
    for (const [key, contentType] of files)
      await putFile(key, "x", { httpMetadata: { contentType } })
    for (const key of ["evil.html", "evil.svg", "blob.bin", "note.txt"]) {
      const res = await dav(`/${key}`, "GET")
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff")
      expect(res.headers.get("Content-Security-Policy")).toBe("sandbox")
    }
    for (const key of ["pic.png", "doc.pdf", "clip.mp4"]) {
      const res = await dav(`/${key}`, "GET")
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff")
      expect(res.headers.get("Content-Security-Policy")).toBeNull()
    }
    expect(
      (await dav("/evil.html", "HEAD")).headers.get("Content-Security-Policy")
    ).toBe("sandbox")
  })

  it("serves content with metadata headers and a revalidating cache policy", async () => {
    await putFile("a.txt", "Hello World")
    const res = await dav("/a.txt", "GET")
    expect(res.status).toBe(200)
    expect(res.headers.get("Content-Type")).toBe("text/plain; charset=utf-8")
    expect(res.headers.get("Accept-Ranges")).toBe("bytes")
    expect(res.headers.get("ETag")).toMatch(/^"/)
    expect(res.headers.get("Cache-Control")).toBe("private, no-cache")
    expect(await res.text()).toBe("Hello World")
  })

  it("404 for a missing file, 301 for a folder without slash", async () => {
    expect((await dav("/ghost.txt", "GET")).status).toBe(404)
    await putDir("docs")
    const res = await call("/webdav/docs", {
      headers: { Authorization: AUTH },
      redirect: "manual",
    })
    expect(res.status).toBe(301)
    expect(res.headers.get("Location")).toBe(`${ORIGIN}/webdav/docs/`)
  })

  it("renders an HTML listing with folders first and an empty state", async () => {
    await putDir("docs")
    await putDir("docs/sub")
    await putFile("docs/z-file.txt", "Z")
    await putFile("docs/a-note.txt", "N")
    const html = await (await dav("/docs/", "GET")).text()
    expect(html).toContain("Davflare")
    expect(html).toContain('href="/webdav/"')
    expect(html).toContain('class="cur"')
    expect(html).toContain("1 B")
    expect(html).toMatch(/\d{4}-\d{2}-\d{2}/)
    const sub = html.indexOf('href="/webdav/docs/sub/"')
    expect(sub).toBeGreaterThan(-1)
    expect(sub).toBeLessThan(html.indexOf("a-note.txt"))
    expect(html.indexOf("a-note.txt")).toBeLessThan(html.indexOf("z-file.txt"))
    await putDir("empty")
    expect(await (await dav("/empty/", "GET")).text()).toContain(
      "This folder is empty"
    )
  })

  it("If-None-Match → 304; weak, list and * forms match; a miss is 200", async () => {
    await putFile("a.txt", "A")
    const etag = (await dav("/a.txt", "GET")).headers.get("ETag")!
    const hit = await dav("/a.txt", "GET", { "If-None-Match": etag })
    expect(hit.status).toBe(304)
    expect(hit.headers.get("ETag")).toBe(etag)
    const bare = (await bucket().head("a.txt"))!.etag
    for (const header of [`W/"${bare}", "other"`, "*", `"nope", "${bare}"`]) {
      expect(
        (await dav("/a.txt", "GET", { "If-None-Match": header })).status
      ).toBe(304)
    }
    expect(
      (await dav("/a.txt", "GET", { "If-None-Match": '"different"' })).status
    ).toBe(200)
  })

  it("If-Modified-Since on an unchanged file is 304, not 412", async () => {
    await putFile("a.txt", "A")
    const later = new Date(Date.now() + 60_000).toUTCString()
    expect(
      (await dav("/a.txt", "GET", { "If-Modified-Since": later })).status
    ).toBe(304)
    expect(
      (
        await dav("/a.txt", "GET", {
          "If-Modified-Since": "Mon, 01 Jan 2001 00:00:00 GMT",
        })
      ).status
    ).toBe(200)
  })

  it("byte ranges: closed, open-ended and suffix", async () => {
    await putFile("a.txt", "Hello World")
    const closed = await dav("/a.txt", "GET", { Range: "bytes=0-4" })
    expect(closed.status).toBe(206)
    expect(closed.headers.get("Content-Range")).toBe("bytes 0-4/11")
    expect(closed.headers.get("Content-Length")).toBe("5")
    expect(await closed.text()).toBe("Hello")
    expect(
      await (await dav("/a.txt", "GET", { Range: "bytes=6-" })).text()
    ).toBe("World")
    const suffix = await dav("/a.txt", "GET", { Range: "bytes=-3" })
    expect(suffix.headers.get("Content-Range")).toBe("bytes 8-10/11")
    expect(await suffix.text()).toBe("rld")
  })

  it("invalid or unsatisfiable ranges fall back to the full body", async () => {
    await putFile("a.txt", "Hello World")
    for (const range of [
      "bytes=abc",
      "bytes=0-1,3-4",
      "bytes=999-",
      "bytes=-0",
    ]) {
      const res = await dav("/a.txt", "GET", { Range: range })
      expect(res.status).toBe(200)
      expect(await res.text()).toBe("Hello World")
    }
  })

  it("If-Range with a stale validator ignores the Range", async () => {
    await putFile("a.txt", "Hello World")
    const res = await dav("/a.txt", "GET", {
      Range: "bytes=0-4",
      "If-Range": '"stale"',
    })
    expect(res.status).toBe(200)
    expect(await res.text()).toBe("Hello World")
  })

  it("a failing If-Match is 412", async () => {
    await putFile("a.txt", "A")
    expect(
      (await dav("/a.txt", "GET", { "If-Match": '"stale-etag"' })).status
    ).toBe(412)
  })

  it("HEAD mirrors GET headers without a body", async () => {
    await putFile("a.txt", "Hello")
    const res = await dav("/a.txt", "HEAD")
    expect(res.status).toBe(200)
    expect(res.headers.get("Content-Type")).toBe("text/plain; charset=utf-8")
    expect(res.headers.get("Content-Length")).toBe("5")
    expect(await res.text()).toBe("")
  })

  it("v1 thumbnails are public and immutable; other internal keys are 404", async () => {
    const digest = "a".repeat(40)
    await putFile(`${R2_KEYS.thumbnailsV1}${digest}.png`, "png-bytes", {
      httpMetadata: { contentType: "image/png" },
    })
    const res = await call(`/webdav/_$flaredrive$/thumbnails/${digest}.png`)
    expect(res.status).toBe(200)
    expect(res.headers.get("Cache-Control")).toBe("max-age=31536000")
    expect(await res.text()).toBe("png-bytes")
    expect(
      (await call(`/webdav/_$flaredrive$/thumbnails/refs/${digest}/a.png`))
        .status
    ).toBe(404)
    await putFile(`${R2_KEYS.trash}x.json`, "{}")
    expect((await dav("/_$flaredrive$/trash/x.json", "GET")).status).toBe(404)
  })
})

describe("webdav: PUT", () => {
  useFreshState()

  it("creates with 201 + Location + ETag and overwrites with 204 + ETag", async () => {
    const created = await dav("/new.txt", "PUT", {}, "hi")
    expect(created.status).toBe(201)
    expect(created.headers.get("Location")).toBe("/webdav/new.txt")
    expect(created.headers.get("ETag")).toBeTruthy()
    expect(await text("new.txt")).toBe("hi")
    const updated = await dav("/new.txt", "PUT", {}, "hello")
    expect(updated.status).toBe(204)
    expect(updated.headers.get("ETag")).toBeTruthy()
  })

  it("fills a generic Content-Type from a safe extension map only", async () => {
    const put = (path: string, headers: Record<string, string>) =>
      dav(path, "PUT", headers, new Uint8Array([1, 2, 3]))
    expect(
      (
        await put("/%E6%88%AA%E5%9B%BE%201.PNG", {
          "Content-Type": "application/octet-stream",
        })
      ).status
    ).toBe(201)
    await put("/paper.pdf", {})
    await put("/note.md", { "Content-Type": "application/octet-stream" })
    await put("/board.canvas", { "Content-Type": "application/octet-stream" })
    await put("/declared.png", { "Content-Type": "image/x-custom" })
    await put("/page.html", { "Content-Type": "application/octet-stream" })
    await put("/icon.svg", { "Content-Type": "application/octet-stream" })
    await put("/noext", { "Content-Type": "application/octet-stream" })
    const type = async (key: string) =>
      (await bucket().head(key))?.httpMetadata?.contentType
    expect(await type("截图 1.PNG")).toBe("image/png")
    expect(await type("paper.pdf")).toBe("application/pdf")
    expect(await type("note.md")).toBe("text/markdown")
    expect(await type("board.canvas")).toBe("application/json")
    expect(await type("declared.png")).toBe("image/x-custom")
    expect(await type("page.html")).toBe("application/octet-stream")
    expect(await type("icon.svg")).toBe("application/octet-stream")
    expect(await type("noext")).toBe("application/octet-stream")
    expect((await dav("/note.md", "GET")).headers.get("Content-Type")).toBe(
      "text/markdown; charset=utf-8"
    )
  })

  it("honours If-Match and If-None-Match: *", async () => {
    await putFile("a.txt", "old")
    expect(
      (await dav("/a.txt", "PUT", { "If-Match": '"stale"' }, "new")).status
    ).toBe(412)
    expect(await text("a.txt")).toBe("old")
    const etag = (await bucket().head("a.txt"))!.etag
    expect(
      (await dav("/a.txt", "PUT", { "If-Match": `"${etag}"` }, "new")).status
    ).toBe(204)
    expect(
      (await dav("/a.txt", "PUT", { "If-None-Match": "*" }, "newer")).status
    ).toBe(412)
    expect(await text("a.txt")).toBe("new")
    expect(
      (await dav("/b.txt", "PUT", { "If-None-Match": "*" }, "fresh")).status
    ).toBe(201)
  })

  it("405 on a collection or a trailing slash, 409 without a parent", async () => {
    await putDir("docs")
    expect((await dav("/docs", "PUT", {}, "x")).status).toBe(405)
    expect((await dav("/a.md/", "PUT", {}, "x")).status).toBe(405)
    expect((await dav("/ghost/child.txt", "PUT", {}, "x")).status).toBe(409)
  })

  it("internal keys are 404 except content-addressed v1 thumbnails", async () => {
    expect(
      (await dav("/_$flaredrive$/trash/evil.json", "PUT", {}, "{}")).status
    ).toBe(404)
    expect(await has(`${R2_KEYS.trash}evil.json`)).toBe(false)
    expect(
      (await dav("/_$flaredrive$/thumbnails/abc", "PUT", {}, "png")).status
    ).toBe(404)
    const digest = "b".repeat(40)
    expect(
      (await dav(`/_$flaredrive$/thumbnails/${digest}.png`, "PUT", {}, "png"))
        .status
    ).toBe(201)
    expect(await text(`${R2_KEYS.thumbnailsV1}${digest}.png`)).toBe("png")
  })

  it("Content-Length at the single-request cap is 413 with guidance", async () => {
    const request = new Request(`${ORIGIN}/webdav/big.bin`, {
      method: "PUT",
      headers: {
        Authorization: AUTH,
        "X-Expected-Entity-Length": String(100 * 1024 * 1024),
      },
      body: "x",
    })
    const res = await handleWebdavRequest(request, env, {
      kind: "owner",
      via: "basic",
    })
    expect(res.status).toBe(413)
    expect(await res.text()).toContain("100MB")
  })
})

describe("webdav: DELETE", () => {
  useFreshState()

  it("moves a file into the trash", async () => {
    await putFile("a.txt", "A")
    expect((await dav("/a.txt", "DELETE")).status).toBe(204)
    expect(await has("a.txt")).toBe(false)
    const records = await bucket().list({ prefix: R2_KEYS.trash })
    expect(records.objects.some((object) => object.key.endsWith(".json"))).toBe(
      true
    )
  })

  it("moves a folder tree into the trash", async () => {
    await putDir("docs")
    await putFile("docs/a.txt", "A")
    await putFile("docs/sub/b.txt", "B")
    expect((await dav("/docs", "DELETE")).status).toBe(204)
    for (const key of ["docs", "docs/a.txt", "docs/sub/b.txt"])
      expect(await has(key)).toBe(false)
  })

  it("404 for missing and internal keys", async () => {
    expect((await dav("/ghost.txt", "DELETE")).status).toBe(404)
    await putFile(`${R2_KEYS.trash}x.json`, "{}")
    expect((await dav("/_$flaredrive$/trash/x.json", "DELETE")).status).toBe(
      404
    )
    expect(await has(`${R2_KEYS.trash}x.json`)).toBe(true)
  })

  it("a locked descendant blocks the folder delete unless its token is presented", async () => {
    await putDir("docs")
    const token = await lockFile("docs/locked.txt")
    expect((await dav("/docs", "DELETE")).status).toBe(423)
    expect(await has("docs/locked.txt")).toBe(true)
    expect(
      (await dav("/docs", "DELETE", { If: `<urn:uuid:${token}>` })).status
    ).toBe(204)
    expect(await has("docs/locked.txt")).toBe(false)
  })
})

describe("webdav: MOVE", () => {
  useFreshState()
  const dest = (path: string) => `${ORIGIN}/webdav/${path}`

  it("moves a file", async () => {
    await putFile("a.txt", "A")
    const res = await dav("/a.txt", "MOVE", { Destination: dest("b.txt") })
    expect(res.status).toBe(201)
    expect(res.headers.get("Location")).toBe("/webdav/b.txt")
    expect(await has("a.txt")).toBe(false)
    expect(await text("b.txt")).toBe("A")
  })

  it("moves a folder with descendants", async () => {
    await putDir("docs")
    await putFile("docs/a.txt", "A")
    await putFile("docs/sub/b.txt", "B")
    expect(
      (await dav("/docs", "MOVE", { Destination: dest("archive") })).status
    ).toBe(201)
    expect(await has("docs")).toBe(false)
    expect(await has("docs/a.txt")).toBe(false)
    expect(await text("archive/a.txt")).toBe("A")
    expect(await text("archive/sub/b.txt")).toBe("B")
    expect((await bucket().head("archive"))?.httpMetadata?.contentType).toBe(
      "application/x-directory"
    )
  })

  it("overwrites by default (204) and honours Overwrite: F (412)", async () => {
    await putFile("a.txt", "A")
    await putFile("b.txt", "B")
    expect(
      (
        await dav("/a.txt", "MOVE", {
          Destination: dest("b.txt"),
          Overwrite: "F",
        })
      ).status
    ).toBe(412)
    expect(await text("b.txt")).toBe("B")
    expect(
      (await dav("/a.txt", "MOVE", { Destination: dest("b.txt") })).status
    ).toBe(204)
    expect(await text("b.txt")).toBe("A")
    expect(await has("a.txt")).toBe(false)
  })

  it("validates source, destination and parent", async () => {
    await putFile("a.txt", "A")
    await putDir("docs")
    expect(
      (await dav("/ghost.txt", "MOVE", { Destination: dest("b.txt") })).status
    ).toBe(404)
    expect(
      (await dav("/docs", "MOVE", { Destination: dest("docs/inner") })).status
    ).toBe(400)
    expect(
      (
        await dav("/a.txt", "MOVE", {
          Destination: dest("_$flaredrive$/trash/evil.json"),
        })
      ).status
    ).toBe(404)
    expect((await dav("/a.txt", "MOVE")).status).toBe(400)
    expect(
      (await dav("/a.txt", "MOVE", { Destination: dest("ghost/b.txt") })).status
    ).toBe(409)
  })

  it("a locked source needs its token", async () => {
    const token = await lockFile("locked.txt")
    expect(
      (await dav("/locked.txt", "MOVE", { Destination: dest("moved.txt") }))
        .status
    ).toBe(423)
    const res = await dav("/locked.txt", "MOVE", {
      Destination: dest("moved.txt"),
      If: `<urn:uuid:${token}>`,
    })
    expect(res.status).toBe(201)
    expect(await text("moved.txt")).toBe("locked")
  })
})

describe("webdav: COPY", () => {
  useFreshState()
  const dest = (path: string) => `${ORIGIN}/webdav/${path}`

  it("copies a file and a folder tree", async () => {
    await putFile("a.txt", "A")
    expect(
      (await dav("/a.txt", "COPY", { Destination: dest("copy.txt") })).status
    ).toBe(201)
    expect(await text("a.txt")).toBe("A")
    expect(await text("copy.txt")).toBe("A")
    await putDir("docs")
    await putFile("docs/a.txt", "A")
    await putFile("docs/sub/b.txt", "B")
    expect(
      (await dav("/docs", "COPY", { Destination: dest("docs-copy") })).status
    ).toBe(201)
    expect(await text("docs/a.txt")).toBe("A")
    expect(await text("docs-copy/sub/b.txt")).toBe("B")
  })

  it("Overwrite: F is 412, the default overwrites with 204", async () => {
    await putFile("a.txt", "A")
    await putFile("b.txt", "B")
    expect(
      (
        await dav("/a.txt", "COPY", {
          Destination: dest("b.txt"),
          Overwrite: "F",
        })
      ).status
    ).toBe(412)
    expect(
      (await dav("/a.txt", "COPY", { Destination: dest("b.txt") })).status
    ).toBe(204)
    expect(await text("b.txt")).toBe("A")
  })

  it("rejects missing sources, internal and cross-origin destinations", async () => {
    await putFile("a.txt", "A")
    expect(
      (await dav("/ghost.txt", "COPY", { Destination: dest("b.txt") })).status
    ).toBe(404)
    expect(
      (
        await dav("/a.txt", "COPY", {
          Destination: dest("_$flaredrive$/shares/evil.json"),
        })
      ).status
    ).toBe(404)
    expect(
      (
        await dav("/a.txt", "COPY", {
          Destination: "http://other.example.com/webdav/b.txt",
        })
      ).status
    ).toBe(400)
  })

  it("copying a locked resource needs no token; the copy is unlocked", async () => {
    await lockFile("locked.txt")
    expect(
      (await dav("/locked.txt", "COPY", { Destination: dest("copy.txt") }))
        .status
    ).toBe(201)
    expect(
      (await bucket().head("copy.txt"))?.customMetadata?.lock_records
    ).toBeUndefined()
    expect((await dav("/copy.txt", "PUT", {}, "free")).status).toBe(204)
  })
})

describe("webdav: LOCK / UNLOCK", () => {
  useFreshState()

  it("an exclusive lock answers 201 with Lock-Token and lockdiscovery", async () => {
    await putFile("a.txt", "A")
    const res = await dav(
      "/a.txt",
      "LOCK",
      { "Content-Type": "application/xml", Timeout: "Second-120" },
      LOCK_BODY
    )
    expect(res.status).toBe(201)
    expect(res.headers.get("Lock-Token")).toMatch(/^<urn:uuid:[0-9a-f-]+>$/)
    const xml = await res.text()
    expect(xml).toContain("<d:locktoken><d:href>urn:uuid:")
    expect(xml).toContain("<d:owner>tester</d:owner>")
    expect(xml).toContain("Second-120")
    expect(await text("a.txt")).toBe("A")
  })

  it("conflicting locks are 423", async () => {
    await lockFile("locked.txt")
    expect(
      (
        await dav(
          "/locked.txt",
          "LOCK",
          { "Content-Type": "application/xml" },
          LOCK_BODY
        )
      ).status
    ).toBe(423)
    expect(
      (
        await dav(
          "/locked.txt",
          "LOCK",
          { "Content-Type": "application/xml" },
          SHARED_LOCK_BODY
        )
      ).status
    ).toBe(423)
    await putFile("s.txt", "S")
    expect((await dav("/s.txt", "LOCK", {}, SHARED_LOCK_BODY)).status).toBe(201)
    expect((await dav("/s.txt", "LOCK", {}, SHARED_LOCK_BODY)).status).toBe(201)
    expect((await dav("/s.txt", "LOCK", {}, LOCK_BODY)).status).toBe(423)
  })

  it("refreshes with the token (200, same token)", async () => {
    const token = await lockFile("locked.txt")
    const res = await dav("/locked.txt", "LOCK", {
      If: `(<urn:uuid:${token}>)`,
      Timeout: "Second-60",
    })
    expect(res.status).toBe(200)
    expect(res.headers.get("Lock-Token")).toBe(`<urn:uuid:${token}>`)
    expect(await res.text()).toContain("Second-60")
  })

  it("locking an unmapped URL creates an empty resource", async () => {
    const res = await dav(
      "/virgin.txt",
      "LOCK",
      { "Content-Type": "application/xml" },
      LOCK_BODY
    )
    expect(res.status).toBe(201)
    expect(res.headers.get("Location")).toBe("/webdav/virgin.txt")
    expect(await has("virgin.txt")).toBe(true)
    expect((await dav("/ghost/child.txt", "LOCK", {}, LOCK_BODY)).status).toBe(
      409
    )
  })

  it("validates the body, Depth and If preconditions", async () => {
    await putFile("a.txt", "A")
    const noLocktype =
      '<?xml version="1.0"?><D:lockinfo xmlns:D="DAV:"><D:lockscope><D:exclusive/></D:lockscope></D:lockinfo>'
    expect((await dav("/a.txt", "LOCK", {}, noLocktype)).status).toBe(400)
    expect(
      (await dav("/a.txt", "LOCK", { Depth: "1" }, LOCK_BODY)).status
    ).toBe(400)
    expect(
      (await dav("/a.txt", "LOCK", { If: "<DAV:no-lock>" }, LOCK_BODY)).status
    ).toBe(412)
    expect(
      (await dav("/a.txt", "LOCK", { If: "(<DAV:no-lock>)" }, LOCK_BODY)).status
    ).toBe(412)
    expect(
      (await dav("/a.txt", "LOCK", { If: "(<unterminated" }, LOCK_BODY)).status
    ).toBe(400)
  })

  it("a depth-infinity folder lock guards new members", async () => {
    await putDir("docs")
    const res = await dav("/docs", "LOCK", { Depth: "infinity" }, LOCK_BODY)
    expect(res.status).toBe(201)
    const token = (res.headers.get("Lock-Token") ?? "")
      .replace(/^<urn:uuid:/, "")
      .replace(/>$/, "")
    expect((await dav("/docs/child.txt", "PUT", {}, "x")).status).toBe(423)
    expect(
      (
        await dav(
          "/docs/child.txt",
          "PUT",
          { If: `(<urn:uuid:${token}>)` },
          "x"
        )
      ).status
    ).toBe(201)
    expect(await text("docs/child.txt")).toBe("x")
    // indirect refresh through the member URL
    expect(
      (await dav("/docs/child.txt", "LOCK", { If: `(<urn:uuid:${token}>)` }))
        .status
    ).toBe(200)
  })

  it("UNLOCK frees the resource; mismatches are 409/423/400/404", async () => {
    const token = await lockFile("locked.txt")
    expect(
      (
        await dav("/locked.txt", "UNLOCK", {
          "Lock-Token": "<urn:uuid:not-it>",
          If: `<urn:uuid:${token}>`,
        })
      ).status
    ).toBe(409)
    expect(
      (
        await dav("/locked.txt", "UNLOCK", {
          "Lock-Token": "<urn:uuid:not-it>",
        })
      ).status
    ).toBe(423)
    expect(
      (
        await dav("/locked.txt", "UNLOCK", {
          "Lock-Token": `<urn:uuid:${token}>`,
        })
      ).status
    ).toBe(204)
    expect((await dav("/locked.txt", "LOCK", {}, LOCK_BODY)).status).toBe(201)
    await putFile("plain.txt", "P")
    expect((await dav("/plain.txt", "UNLOCK")).status).toBe(400)
    expect(
      (
        await dav("/plain.txt", "UNLOCK", {
          "Lock-Token": "<urn:uuid:whatever>",
        })
      ).status
    ).toBe(409)
    expect(
      (
        await dav("/ghost.txt", "UNLOCK", {
          "Lock-Token": "<urn:uuid:whatever>",
        })
      ).status
    ).toBe(404)
  })

  it("keeps the lock across the lock owner's PUT (Finder: LOCK → PUT → UNLOCK)", async () => {
    const token = await lockFile("doc.txt")
    expect(
      (await dav("/doc.txt", "PUT", { If: `(<urn:uuid:${token}>)` }, "saved"))
        .status
    ).toBe(204)
    expect((await dav("/doc.txt", "PUT", {}, "intruder")).status).toBe(423)
    expect(
      (await dav("/doc.txt", "UNLOCK", { "Lock-Token": `<urn:uuid:${token}>` }))
        .status
    ).toBe(204)
    expect(await text("doc.txt")).toBe("saved")
  })
})

describe("webdav: POST multipart extension", () => {
  useFreshState()

  async function create(path: string): Promise<string> {
    const res = await dav(path, "POST")
    expect(res.status).toBe(200)
    const body = (await res.json()) as { key: string; uploadId: string }
    expect(body.key).toBe(path.replace(/^\/|\?uploads$/g, ""))
    return body.uploadId
  }

  it("assembles parts", async () => {
    const uploadId = await create("/big.bin?uploads")
    const part1 = await dav(
      `/big.bin?uploadId=${uploadId}&partNumber=1`,
      "PUT",
      {},
      new Uint8Array(5 * 1024 * 1024).fill(104)
    )
    expect(part1.status).toBe(200)
    const part2 = await dav(
      `/big.bin?uploadId=${uploadId}&partNumber=2`,
      "PUT",
      {},
      "world"
    )
    const complete = await dav(
      `/big.bin?uploadId=${uploadId}`,
      "POST",
      { "Content-Type": "application/json" },
      JSON.stringify({
        parts: [
          { partNumber: 1, etag: part1.headers.get("etag") },
          { partNumber: 2, etag: part2.headers.get("etag") },
        ],
      })
    )
    expect(complete.status).toBe(200)
    expect(complete.headers.get("etag")).toMatch(/^"/)
    expect((await bucket().head("big.bin"))?.size).toBe(5 * 1024 * 1024 + 5)
  })

  it("rejects bad parts, ids and bodies", async () => {
    const uploadId = await create("/x.bin?uploads")
    const fabricated = await dav(
      `/x.bin?uploadId=${uploadId}`,
      "POST",
      {},
      JSON.stringify({ parts: [{ partNumber: 1, etag: "fabricated" }] })
    )
    expect(fabricated.status).toBe(400)
    expect(await has("x.bin")).toBe(false)
    expect(
      (await dav("/a.bin?uploadId=abc&partNumber=0", "PUT", {}, "x")).status
    ).toBe(400)
    expect(
      (await dav("/a.bin?uploadId=abc&partNumber=xyz", "PUT", {}, "x")).status
    ).toBe(400)
    expect(
      (await dav("/big.bin?uploadId=missing", "POST", {}, "{not json")).status
    ).toBe(400)
    expect(
      (
        await dav(
          "/big.bin?uploadId=missing",
          "POST",
          {},
          JSON.stringify({ parts: "nope" })
        )
      ).status
    ).toBe(400)
    const noParams = await dav("/a.txt", "POST")
    expect(noParams.status).toBe(405)
    expect(noParams.headers.get("Allow")).toContain("PUT")
  })
})
