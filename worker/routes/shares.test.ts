import { describe, expect, it } from "vitest"
import type { ShareSummary } from "@shared/api/shares"
import { R2_KEYS } from "@shared/constants"
import {
  bucket,
  call,
  createToken,
  login,
  ORIGIN,
  ownerBasic,
  putDir,
  putFile,
  useFreshState,
} from "../test/helpers"

const owner = { Authorization: ownerBasic() }

async function share(body: Record<string, unknown>): Promise<ShareSummary> {
  const res = await call("/api/shares", {
    method: "POST",
    json: body,
    headers: owner,
  })
  expect(res.status).toBe(200)
  return (await res.json()) as ShareSummary
}

describe("/api/shares", () => {
  useFreshState()

  it("requires the owner or an api token (plain 401)", async () => {
    const res = await call("/api/shares")
    expect(res.status).toBe(401)
    expect(await res.text()).toBe("Unauthorized")
    const { key } = await createToken({ name: "t" })
    expect(
      (
        await call("/api/shares", {
          headers: { Authorization: `Bearer ${key}` },
        })
      ).status
    ).toBe(200)
  })

  it("creates file and folder shares with the legacy shape", async () => {
    await putFile("docs/a.txt", "hello")
    await putDir("album")
    const file = await share({ key: "/docs/a.txt" })
    expect(file).toMatchObject({
      key: "docs/a.txt",
      name: "a.txt",
      isDir: false,
      expiresAt: null,
      extractCode: null,
      hasExtractCode: false,
    })
    expect(file.token).toMatch(/^[0-9a-f]{32}$/)
    expect(file.url).toBe(`${ORIGIN}/share/${file.token}`)
    const folder = await share({ key: "album/" })
    expect(folder).toMatchObject({ key: "album", isDir: true })
    // prefix-only folders count as folders too
    await putFile("virtual/x.txt")
    expect((await share({ key: "virtual" })).isDir).toBe(true)
    const stored = await (await bucket().get(
      `${R2_KEYS.shares}${file.token}.json`
    ))!.json<Record<string, unknown>>()
    expect(stored).toMatchObject({
      key: "docs/a.txt",
      name: "a.txt",
      isDir: false,
      expiresAt: null,
    })
  })

  it("validates input", async () => {
    await putFile("a.txt")
    const post = (body: unknown) =>
      call("/api/shares", { method: "POST", json: body, headers: owner })
    expect((await post({ key: "missing.txt" })).status).toBe(404)
    expect((await post({ key: "" })).status).toBe(400)
    expect((await post({ key: "_$flaredrive$/config.json" })).status).toBe(400)
    const short = await post({ key: "a.txt", extractCode: "12" })
    expect(short.status).toBe(400)
    expect(await short.text()).toBe("提取码需为 4–32 位")
    for (const bad of ["soon", -1, 1e9])
      expect((await post({ key: "a.txt", expiresInHours: bad })).status).toBe(
        400
      )
    const timed = (await (
      await post({ key: "a.txt", expiresInHours: 24, extractCode: "  abcd  " })
    ).json()) as ShareSummary
    expect(timed.extractCode).toBe("abcd")
    expect(Date.parse(timed.expiresAt!) - Date.now()).toBeGreaterThan(
      23 * 3600_000
    )
  })

  it("lists newest first and revokes idempotently", async () => {
    await putFile("a.txt")
    const first = await share({ key: "a.txt" })
    await new Promise((r) => setTimeout(r, 5))
    const second = await share({ key: "a.txt" })
    await bucket().put(`${R2_KEYS.shares}broken.json`, "{nope")
    const list = (await (
      await call("/api/shares", { headers: owner })
    ).json()) as ShareSummary[]
    expect(list.map((s) => s.token)).toEqual([second.token, first.token])
    expect(
      (
        await call(`/api/shares?token=${first.token}`, {
          method: "DELETE",
          headers: owner,
        })
      ).status
    ).toBe(204)
    expect(
      (
        await call(`/api/shares?token=${first.token}`, {
          method: "DELETE",
          headers: owner,
        })
      ).status
    ).toBe(204)
  })

  it("lists file shares with their target, so the page needs no stat per share", async () => {
    await putFile("docs/a.txt", "hello", {
      httpMetadata: { contentType: "text/plain" },
    })
    await putFile("docs/gone.txt")
    await putDir("album")
    const file = await share({ key: "docs/a.txt" })
    const gone = await share({ key: "docs/gone.txt" })
    const folder = await share({ key: "album" })
    expect(file.target).toBeUndefined()
    await bucket().delete("docs/gone.txt")

    const list = (await (
      await call("/api/shares", { headers: owner })
    ).json()) as ShareSummary[]
    const byToken = new Map(list.map((each) => [each.token, each]))
    const stat = await (
      await call("/api/stat?path=docs/a.txt", { headers: owner })
    ).json()
    expect(byToken.get(file.token)!.target).toEqual(stat)
    expect(byToken.get(gone.token)!.target).toBeNull()
    expect(byToken.get(folder.token)).not.toHaveProperty("target")
  })

  it("confines root tokens and blocks read-only tokens from writing", async () => {
    await putFile("team/a.txt")
    await putFile("private/b.txt")
    const outside = await share({ key: "private/b.txt" })
    const { key } = await createToken({ name: "team", root: "team" })
    const auth = { Authorization: `Bearer ${key}` }
    expect(
      (
        await call("/api/shares", {
          method: "POST",
          json: { key: "private/b.txt" },
          headers: auth,
        })
      ).status
    ).toBe(403)
    expect(
      (
        await call("/api/shares", {
          method: "POST",
          json: { key: "team/a.txt" },
          headers: auth,
        })
      ).status
    ).toBe(200)
    const visible = (await (
      await call("/api/shares", { headers: auth })
    ).json()) as ShareSummary[]
    expect(visible.map((s) => s.key)).toEqual(["team/a.txt"])
    expect(
      (
        await call(`/api/shares?token=${outside.token}`, {
          method: "DELETE",
          headers: auth,
        })
      ).status
    ).toBe(403)
    const readOnly = await createToken({ name: "ro", readOnly: true })
    expect(
      (
        await call("/api/shares", {
          method: "POST",
          json: { key: "team/a.txt" },
          headers: { Authorization: `Bearer ${readOnly.key}` },
        })
      ).status
    ).toBe(403)
  })

  it("accepts the owner session with a same-origin request", async () => {
    await putFile("a.txt")
    const cookie = await login()
    const res = await call("/api/shares", {
      method: "POST",
      json: { key: "a.txt" },
      cookie,
      headers: { Origin: ORIGIN },
    })
    expect(res.status).toBe(200)
    const csrf = await call("/api/shares", {
      method: "POST",
      json: { key: "a.txt" },
      cookie,
      headers: { Origin: "https://evil.test" },
    })
    expect(csrf.status).toBe(403)
  })
})

describe("/share/{token}", () => {
  useFreshState()

  it("renders a hardened landing page in the visitor's language", async () => {
    await putFile("docs/shareable.txt", "share me 中文", {
      httpMetadata: { contentType: "text/plain" },
    })
    const s = await share({ key: "docs/shareable.txt" })
    const res = await call(`/share/${s.token}`)
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain("shareable.txt")
    expect(html).toContain("download=1")
    expect(html).toContain("Download")
    expect(html).toContain("share me 中文")
    const csp = res.headers.get("Content-Security-Policy")!
    expect(csp).toContain("default-src 'none'")
    expect(csp).toMatch(/script-src 'nonce-[^']+'/)
    expect(csp).toContain("frame-ancestors 'none'")
    expect(res.headers.get("X-Frame-Options")).toBe("DENY")
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff")
    const nonce = /script-src 'nonce-([^']+)'/.exec(csp)![1]
    expect(html).toContain(`<script nonce="${nonce}">`)
    const zh = await (
      await call(`/share/${s.token}`, {
        headers: { "Accept-Language": "zh-CN" },
      })
    ).text()
    expect(zh).toContain("下载")
  })

  it("serves raw bytes with sandbox (except PDF), attachments and ranges", async () => {
    await putFile("a.txt", "0123456789", {
      httpMetadata: { contentType: "text/plain" },
    })
    await putFile("doc.pdf", "%PDF-1.7", {
      httpMetadata: { contentType: "application/pdf" },
    })
    await putFile("pic.png", new Uint8Array([137, 80, 78, 71]), {
      httpMetadata: { contentType: "image/png" },
    })
    const text = await share({ key: "a.txt" })
    const pdf = await share({ key: "doc.pdf" })
    const png = await share({ key: "pic.png" })

    const raw = await call(`/share/${text.token}?raw=1`)
    expect(raw.headers.get("Content-Disposition")).toMatch(/^inline/)
    expect(raw.headers.get("Content-Security-Policy")).toBe("sandbox")
    expect(raw.headers.get("X-Content-Type-Options")).toBe("nosniff")
    expect(raw.headers.get("Content-Type")).toBe("text/plain; charset=utf-8")
    expect(await raw.text()).toBe("0123456789")

    const download = await call(`/share/${text.token}?download=1`)
    expect(download.headers.get("Content-Disposition")).toMatch(
      /^attachment; filename="a.txt"/
    )

    const ranged = await call(`/share/${text.token}?raw=1`, {
      headers: { Range: "bytes=2-5" },
    })
    expect(ranged.status).toBe(206)
    expect(ranged.headers.get("Content-Range")).toBe("bytes 2-5/10")
    expect(await ranged.text()).toBe("2345")

    const pdfRaw = await call(`/share/${pdf.token}?raw=1`)
    expect(pdfRaw.headers.get("Content-Security-Policy")).toBeNull()
    expect(pdfRaw.headers.get("Content-Disposition")).toMatch(/^inline/)

    const landing = await (await call(`/share/${png.token}`)).text()
    expect(landing).toContain("<img")
    expect(landing).toContain("raw=1")
  })

  it("answers HEAD cheaply with the same semantics", async () => {
    await putFile("a.txt", "abc", {
      httpMetadata: { contentType: "text/plain" },
    })
    await putDir("folder")
    const file = await share({ key: "a.txt" })
    const folder = await share({ key: "folder" })
    const landing = await call(`/share/${file.token}`, { method: "HEAD" })
    expect(landing.status).toBe(200)
    expect(landing.headers.get("Content-Type")).toBe("text/html; charset=utf-8")
    const bytes = await call(`/share/${file.token}?download=1`, {
      method: "HEAD",
    })
    expect(bytes.status).toBe(200)
    expect(bytes.headers.get("Content-Length")).toBe("3")
    expect(await bytes.text()).toBe("")
    const folderHead = await call(`/share/${folder.token}`, { method: "HEAD" })
    expect(folderHead.headers.get("Content-Type")).toBe(
      "text/html; charset=utf-8"
    )
    const zipHead = await call(`/share/${folder.token}?download=1`, {
      method: "HEAD",
    })
    expect(zipHead.status).toBe(200)
    expect(zipHead.headers.get("Content-Type")).toBe("application/zip")
  })

  it("shows the folder badge on folder landing pages", async () => {
    await putDir("trip")
    const folder = await share({ key: "trip" })
    expect(await (await call(`/share/${folder.token}`)).text()).toContain(
      "Folder (zip download)"
    )
  })

  // Folder zips stream through services/archive (files slice); covered once that lands.
  it.todo("streams folder shares as a zip rooted at the folder")

  it("returns 404 for missing/revoked and 410 for expired links", async () => {
    await putFile("a.txt")
    expect((await call("/share/0123456789abcdef0123456789abcdef")).status).toBe(
      404
    )
    expect((await call("/share/not%2Fa%2Ftoken")).status).toBe(404)
    const s = await share({ key: "a.txt" })
    await call(`/api/shares?token=${s.token}`, {
      method: "DELETE",
      headers: owner,
    })
    expect((await call(`/share/${s.token}`)).status).toBe(404)
    expect((await call(`/share/${s.token}?download=1`)).status).toBe(404)
    const expired = await share({ key: "a.txt", expiresInHours: 0.00001 })
    await new Promise((r) => setTimeout(r, 60))
    expect((await call(`/share/${expired.token}`)).status).toBe(410)
    expect((await call(`/share/${expired.token}?download=1`)).status).toBe(410)
  })

  it("gates extract codes with a form, a code query and an HMAC cookie", async () => {
    await putFile("secret.txt", "share me", {
      httpMetadata: { contentType: "text/plain" },
    })
    const s = await share({ key: "secret.txt", extractCode: "fd42" })
    const form = await call(`/share/${s.token}`, {
      headers: { "Accept-Language": "zh-CN" },
    })
    expect(form.status).toBe(200)
    expect(await form.text()).toContain("提取码")
    expect(form.headers.get("Content-Security-Policy")).toContain(
      "form-action 'self'"
    )
    expect((await call(`/share/${s.token}?code=wrong`)).status).toBe(403)
    expect(
      await (await call(`/share/${s.token}?code=fd42&download=1`)).text()
    ).toBe("share me")
    expect((await call(`/share/${s.token}`, { method: "HEAD" })).status).toBe(
      403
    )

    const wrong = await call(`/share/${s.token}`, {
      method: "POST",
      body: "code=nope",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    })
    expect(wrong.status).toBe(403)
    const ok = await call(`/share/${s.token}`, {
      method: "POST",
      body: "code=fd42",
      redirect: "manual",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    })
    expect(ok.status).toBe(303)
    expect(ok.headers.get("Location")).toBe(`/share/${s.token}`)
    const setCookie = ok.headers.get("Set-Cookie")!
    expect(setCookie).toContain(`Path=/share/${s.token}`)
    expect(setCookie).toContain("HttpOnly")
    expect(setCookie).toContain("Secure")
    const cookie = setCookie.split(";")[0]!
    expect(cookie).toMatch(/^fd_share_code=v2\.[0-9a-f]{64}$/)
    expect(
      await (await call(`/share/${s.token}`, { cookie })).text()
    ).toContain("secret.txt")
    expect(
      await (await call(`/share/${s.token}?raw=1`, { cookie })).text()
    ).toBe("share me")

    // The legacy cookie (sha256 of the code) can be computed by anyone and is no longer accepted.
    const legacy = await call(`/share/${s.token}`, {
      cookie:
        "fd_share_code=0b8a9e7e0d6ab0a8a7d0a1e9f9e1d8c7b6a5f4e3d2c1b0a9f8e7d6c5b4a3f2e1",
    })
    expect(legacy.status).toBe(200)
    expect(await legacy.text()).not.toContain("share me")

    // A correct ?code= also hands out the cookie for previews and seeks.
    expect(
      (await call(`/share/${s.token}?code=fd42`)).headers.get("Set-Cookie")
    ).toContain("fd_share_code=v2.")
  })

  it("rate-limits code guesses before comparing them", async () => {
    await putFile("secret.txt", "x")
    const s = await share({ key: "secret.txt", extractCode: "right1" })
    const ip = "198.51.100.7"
    const statuses: number[] = []
    for (let i = 0; i < 12; i++) {
      statuses.push(
        (
          await call(`/share/${s.token}?code=wrong${i}`, {
            headers: { "CF-Connecting-IP": ip },
          })
        ).status
      )
    }
    expect(statuses.slice(0, 10).every((status) => status === 403)).toBe(true)
    expect(statuses.at(-1)).toBe(429)
    // Even the right code is refused while throttled.
    expect(
      (
        await call(`/share/${s.token}?code=right1&download=1`, {
          headers: { "CF-Connecting-IP": ip },
        })
      ).status
    ).toBe(429)
    // Another visitor is unaffected.
    expect(
      (await call(`/share/${s.token}?code=right1&download=1`)).status
    ).toBe(200)
  })
})
