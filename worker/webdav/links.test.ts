/**
 * Signed file links: `GET /api/file-link` (owner) and their use on `/webdav/{key}` — one file,
 * GET/HEAD only, until they expire, streamable with Range.
 */
import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import type { FileLinkResponse } from "@shared/api/files"
import type { Env } from "../env"
import {
  assertFileLink,
  fileLinkExpiry,
  signFileLink,
} from "../core/auth/fileLinks"
import {
  call,
  createToken,
  login,
  ownerBasic,
  putDir,
  putFile,
  useFreshState,
} from "../test/helpers"

const BYTES = "0123456789abcdefghij"

async function mint(path: string): Promise<FileLinkResponse> {
  const res = await call(`/api/file-link?path=${encodeURIComponent(path)}`, {
    headers: { Authorization: ownerBasic() },
  })
  expect(res.status).toBe(200)
  expect(res.headers.get("Cache-Control")).toBe("no-store")
  return (await res.json()) as FileLinkResponse
}

describe("signed file links", () => {
  useFreshState()

  it("the owner gets a link that streams the file with Range, without credentials", async () => {
    await putFile("clips/a b.mp4", BYTES, {
      httpMetadata: { contentType: "video/mp4" },
    })
    const link = await mint("clips/a b.mp4")
    expect(link.url).toMatch(
      /^\/webdav\/clips\/a%20b\.mp4\?exp=\d+&sig=[0-9a-f]{64}$/
    )
    const ttl = Date.parse(link.expiresAt) - Date.now()
    expect(ttl).toBeGreaterThan(59 * 60_000)
    expect(ttl).toBeLessThanOrEqual(2 * 60 * 60_000)

    const whole = await call(link.url)
    expect(whole.status).toBe(200)
    expect(whole.headers.get("Content-Type")).toBe("video/mp4")
    expect(whole.headers.get("Referrer-Policy")).toBe("no-referrer")
    expect(await whole.text()).toBe(BYTES)

    const part = await call(link.url, { headers: { Range: "bytes=5-9" } })
    expect(part.status).toBe(206)
    expect(part.headers.get("Content-Range")).toBe("bytes 5-9/20")
    expect(await part.text()).toBe("56789")

    const head = await call(link.url, { method: "HEAD" })
    expect(head.status).toBe(200)
    expect(head.headers.get("Content-Length")).toBe("20")
  })

  it("only the owner can ask for one; sessions work too", async () => {
    await putFile("a.txt", "A")
    expect((await call("/api/file-link?path=a.txt")).status).toBe(401)
    const { key } = await createToken({
      name: "api",
      scopes: ["api", "webdav"],
    })
    expect(
      (
        await call("/api/file-link?path=a.txt", {
          headers: { Authorization: `Bearer ${key}` },
        })
      ).status
    ).toBe(401)
    const cookie = await login()
    expect((await call("/api/file-link?path=a.txt", { cookie })).status).toBe(
      200
    )
  })

  it("rejects bad paths like the other file endpoints", async () => {
    for (const path of ["", "docs/../etc", "_$flaredrive$/shares/x.json"]) {
      const res = await call(
        `/api/file-link?path=${encodeURIComponent(path)}`,
        { headers: { Authorization: ownerBasic() } }
      )
      expect(res.status).toBe(400)
    }
  })

  it("a link opens that one file and nothing else", async () => {
    await putFile("a.txt", "A")
    await putFile("b.txt", "B")
    await putDir("folder")
    await putFile("folder/c.txt", "C")
    const link = await mint("a.txt")
    const query = link.url.slice(link.url.indexOf("?"))

    // Another file with the same signature.
    expect((await call(`/webdav/b.txt${query}`)).status).toBe(403)
    // Writing, listing or deleting through it.
    expect((await call(link.url, { method: "PUT", body: "evil" })).status).toBe(
      401
    )
    expect((await call(link.url, { method: "DELETE" })).status).toBe(401)
    expect((await call(link.url, { method: "PROPFIND" })).status).toBe(401)
    expect((await call(`/webdav/${query}`)).status).toBe(404)
    // A link minted for a folder does not list it.
    const folder = await mint("folder")
    const listed = await call(folder.url, { redirect: "manual" })
    expect([301, 404]).toContain(listed.status)
    if (listed.status === 301) {
      const target = listed.headers.get("Location")!
      expect((await call(target)).status).toBe(404)
    }
    expect(await (await call(link.url)).text()).toBe("A")
  })

  it("a tampered, expired or far-future link is 403, even for the owner", async () => {
    await putFile("a.txt", "A")
    const link = await mint("a.txt")
    const url = new URL(link.url, "https://drive.test")
    const exp = Number(url.searchParams.get("exp"))
    const sig = url.searchParams.get("sig")!

    const flipped = `${sig.slice(0, -1)}${sig.endsWith("0") ? "1" : "0"}`
    for (const query of [
      `exp=${exp}&sig=${flipped}`,
      `exp=${exp + 3600}&sig=${sig}`,
      `exp=${exp}`,
      `sig=${sig}`,
      `exp=abc&sig=${sig}`,
    ]) {
      const res = await call(`/webdav/a.txt?${query}`, {
        headers: { Authorization: ownerBasic() },
      })
      expect(res.status, query).toBe(403)
    }

    const e = env as unknown as Env
    const now = Date.now()
    const old = await signFileLink(e, "a.txt", now - 3 * 60 * 60_000)
    expect((await call(old.url)).status).toBe(403)
    const later = await signFileLink(e, "a.txt", now + 3 * 60 * 60_000)
    expect((await call(later.url)).status).toBe(403)
  })

  it("changing the owner password revokes every link", async () => {
    const e = env as unknown as Env
    const link = await signFileLink(e, "a.txt")
    const url = new URL(link.url, "https://drive.test")
    await expect(assertFileLink(e, "a.txt", url)).resolves.toBeUndefined()
    await expect(
      assertFileLink({ ...e, WEBDAV_PASSWORD: "rotated" }, "a.txt", url)
    ).rejects.toMatchObject({ status: 403 })
  })

  it("expiry is the full hour after now + 1 h", () => {
    const hour = 3600
    expect(fileLinkExpiry(0)).toBe(hour)
    expect(fileLinkExpiry(1000)).toBe(2 * hour)
    expect(fileLinkExpiry((5 * hour - 1) * 1000)).toBe(6 * hour)
    expect(fileLinkExpiry(5 * hour * 1000)).toBe(6 * hour)
  })
})
