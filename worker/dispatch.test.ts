import { describe, expect, it } from "vitest"
import { R2_KEYS } from "@shared/constants"
import {
  bucket,
  call,
  login,
  ORIGIN,
  ownerBasic,
  putFile,
  useFreshState,
} from "./test/helpers"
import { isAppPath, serveAsset } from "./index"

async function setFlags(flags: Record<string, boolean>) {
  await bucket().put(R2_KEYS.config, JSON.stringify(flags))
}

describe("host dispatch", () => {
  useFreshState()

  it("missing hashed assets are 404, not the SPA's index.html", async () => {
    const spa = (body: string, type: string) =>
      ({
        fetch: async () =>
          new Response(body, { headers: { "Content-Type": type } }),
      }) as unknown as Fetcher
    const html = spa("<!doctype html>", "text/html; charset=utf-8")
    const gone = await serveAsset(
      new Request("https://drive.test/assets/Lightbox-old.js"),
      { ASSETS: html }
    )
    expect(gone.status).toBe(404)
    expect(gone.headers.get("Cache-Control")).toBe("no-store")
    // Routes of the SPA still get index.html, and real assets pass through.
    expect(
      (
        await serveAsset(new Request("https://drive.test/files/a"), {
          ASSETS: html,
        })
      ).status
    ).toBe(200)
    const js = spa("export {}", "text/javascript")
    expect(
      (
        await serveAsset(
          new Request("https://drive.test/assets/index-new.js"),
          { ASSETS: js }
        )
      ).status
    ).toBe(200)
  })

  it("recognises app paths", () => {
    for (const path of [
      "/api",
      "/api/list",
      "/webdav",
      "/webdav/a",
      "/mcp",
      "/share/x",
      "/collect/y",
    ]) {
      expect(isAppPath(path)).toBe(true)
    }
    for (const path of [
      "/",
      "/files/a",
      "/apix",
      "/webdavx",
      "/shares",
      "/requests",
    ]) {
      expect(isAppPath(path)).toBe(false)
    }
  })

  it("sends every SITES_HOST request to the sites host handler, even /api paths", async () => {
    // `/api/list` on the sites host is the site "api", never the drive API.
    const res = await call("https://sites.test/api/list", {
      headers: { Authorization: ownerBasic() },
    })
    expect(res.status).toBe(404)
    expect(res.headers.get("Content-Type")).toContain("text/html")
    await putFile("sites/hello/index.html", "<h1>hello</h1>")
    expect(await (await call("https://Sites.Test./hello/")).text()).toContain(
      "hello"
    )
  })

  it("serves a custom site domain at / but keeps app paths on the drive", async () => {
    await bucket().put(`${R2_KEYS.siteHostnames}blog.example.com`, "blog")
    await putFile("sites/blog/index.html", "<h1>blog</h1>")
    expect(await (await call("https://blog.example.com/")).text()).toContain(
      "blog"
    )
    const api = await call("https://blog.example.com/api/list?path=", {
      headers: { Authorization: ownerBasic() },
    })
    expect(api.status).toBe(200)
  })
})

describe("feature gates", () => {
  useFreshState()

  it("webdav off: 404 for Basic/token clients, the web session still passes", async () => {
    await setFlags({ webdav: false })
    expect(
      (
        await call("/webdav/", {
          method: "PROPFIND",
          headers: { Authorization: ownerBasic() },
        })
      ).status
    ).toBe(404)
    const cookie = await login()
    // passes the gate and reaches the WebDAV router
    expect(
      (
        await call("/webdav/", {
          method: "PROPFIND",
          cookie,
          headers: { Origin: ORIGIN, Depth: "0" },
        })
      ).status
    ).toBe(207)
  })

  it("webdav on: custom methods reach the WebDAV router", async () => {
    const expected: Record<string, number> = {
      PROPFIND: 207,
      MKCOL: 201,
      LOCK: 201,
      OPTIONS: 200,
    }
    for (const [method, status] of Object.entries(expected)) {
      const path =
        method === "PROPFIND" ? "/webdav/" : `/webdav/x-${method.toLowerCase()}`
      const body =
        method === "LOCK"
          ? '<?xml version="1.0"?><D:lockinfo xmlns:D="DAV:"><D:lockscope><D:exclusive/></D:lockscope><D:locktype><D:write/></D:locktype></D:lockinfo>'
          : undefined
      const headers = {
        Authorization: ownerBasic(),
        Depth: method === "PROPFIND" ? "0" : "infinity",
      }
      expect((await call(path, { method, headers, body })).status).toBe(status)
    }
  })

  it("the X-Davflare-UI header is no longer a bypass", async () => {
    await setFlags({ webdav: false })
    const res = await call("/webdav/", {
      method: "PROPFIND",
      headers: { Authorization: ownerBasic(), "X-Davflare-UI": "1" },
    })
    expect(res.status).toBe(404)
  })

  it("mcp needs both the mcp and the apiKey switch", async () => {
    await setFlags({ mcp: false })
    expect((await call("/mcp", { method: "POST" })).status).toBe(404)
    await setFlags({ apiKey: false })
    const { clearAllCaches } = await import("./core/cache")
    clearAllCaches()
    expect((await call("/mcp", { method: "POST" })).status).toBe(404)
    await setFlags({})
    clearAllCaches()
    // Both switches on: the gate lets the request through to MCP's own auth.
    expect((await call("/mcp", { method: "POST" })).status).toBe(401)
  })

  it("public surfaces are reachable without credentials", async () => {
    // Unknown tokens: the public routers answer (404), never the auth layer (401).
    expect((await call("/share/abc")).status).toBe(404)
    expect((await call("/collect/abc")).status).toBe(404)
  })

  it("errors are negotiated: JSON for the app, text for scripts", async () => {
    await putFile("a.txt")
    const json = await call("/api/list?path=a.txt", {
      headers: { Authorization: ownerBasic(), Accept: "application/json" },
    })
    expect(json.headers.get("Content-Type")).toContain("application/json")
    expect(await json.json()).toEqual({
      error: {
        code: "not_a_directory",
        message: "path 是文件，请使用 /api/download 下载",
      },
    })
    const text = await call("/api/list?path=a.txt", {
      headers: { Authorization: ownerBasic() },
    })
    expect(text.headers.get("Content-Type")).toContain("text/plain")
    expect(await text.text()).toBe("path 是文件，请使用 /api/download 下载")
  })
})
