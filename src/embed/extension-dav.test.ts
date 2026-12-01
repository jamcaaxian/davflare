import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it, vi } from "vitest"

/**
 * `extension/dav.js` (the bookmark library's WebDAV client) is a plain script for the extension's
 * pages and service worker, so it is evaluated from source here.
 */
interface DavClient {
  probe(): Promise<{ ok: boolean; kind?: string }>
}
const DavflareDav = new Function(
  `${readFileSync(resolve(import.meta.dirname, "../../extension/dav.js"), "utf8")}\nreturn DavflareDav`
)() as {
  createDavClient(options: Record<string, unknown>): DavClient
}

describe("extension WebDAV client", () => {
  it("authenticates with its own header and never with browser credentials", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response("", {
          status: 401,
          headers: { "WWW-Authenticate": 'Basic realm="WebDAV"' },
        })
    )
    const client = DavflareDav.createDavClient({
      instanceUrl: "https://drive.example.com",
      username: "ada",
      password: "wrong",
      fetchImpl,
    })
    const result = await client.probe()
    expect(result).toMatchObject({ ok: false, kind: "unauthorized" })
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    // "omit": a refused password must come back as a 401, not open Chrome's sign-in prompt.
    expect(init.credentials).toBe("omit")
    expect(new Headers(init.headers).get("Authorization")).toBe(
      `Basic ${btoa("ada:wrong")}`
    )
  })
})
