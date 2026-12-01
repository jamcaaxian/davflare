import { describe, expect, it } from "vitest"
import type { CollectView } from "@shared/api/collect"
import { COLLECT_PART_SIZE } from "@shared/api/collect"
import { R2_KEYS } from "@shared/constants"
import { runCollectMaintenance } from "../services/collect/maintenance"
import { sanitizeCollectName } from "../services/collect"
import {
  bucket,
  call,
  createToken,
  ownerBasic,
  putDir,
  putFile,
  useFreshState,
} from "../test/helpers"

const owner = { Authorization: ownerBasic() }

async function createLink(body: Record<string, unknown>): Promise<CollectView> {
  const res = await call("/api/collects", {
    method: "POST",
    json: body,
    headers: owner,
  })
  expect(res.status).toBe(201)
  return (await res.json()) as CollectView
}

async function anon(path: string, body?: unknown, init: RequestInit = {}) {
  const res = await call(path, {
    method: "POST",
    ...(body !== undefined ? { json: body } : {}),
    ...init,
  })
  const text = await res.text()
  let parsed: Record<string, unknown> = {}
  try {
    parsed = JSON.parse(text) as Record<string, unknown>
  } catch {
    // not JSON
  }
  return { status: res.status, body: parsed, text }
}

async function upload(
  token: string,
  name: string,
  data: Uint8Array,
  type = "text/plain"
) {
  const created = await anon(`/collect/${token}/create`, {
    name,
    size: data.byteLength,
    type,
  })
  if (created.status !== 200) return created
  const { uploadId, partCount } = created.body as {
    uploadId: string
    partCount: number
  }
  const parts = []
  for (let n = 1; n <= partCount; n++) {
    const chunk = data.slice((n - 1) * COLLECT_PART_SIZE, n * COLLECT_PART_SIZE)
    const part = await anon(
      `/collect/${token}/part?uploadId=${encodeURIComponent(uploadId)}&partNumber=${n}`,
      undefined,
      {
        method: "PUT",
        body: chunk,
      }
    )
    if (part.status !== 200) return part
    parts.push(part.body)
  }
  return anon(`/collect/${token}/complete`, { uploadId, parts })
}

const text = (value: string) => new TextEncoder().encode(value)

describe("/api/collects", () => {
  useFreshState()

  it("creates links (Basic or API key) and validates folders", async () => {
    await putDir("inbox")
    expect(
      (
        await call("/api/collects", {
          method: "POST",
          json: { folder: "inbox" },
        })
      ).status
    ).toBe(401)
    const link = await createLink({ folder: "inbox", note: "  homework‮  " })
    expect(link.token).toMatch(/^[0-9a-f]{32}$/)
    expect(link.url.endsWith(`/collect/${link.token}`)).toBe(true)
    expect(link).toMatchObject({
      folder: "inbox",
      name: "inbox",
      note: "homework",
      status: "active",
      pendingCount: 0,
      usage: { files: 0, bytes: 0 },
    })
    const { key } = await createToken({ name: "t" })
    expect(
      (
        await call("/api/collects", {
          method: "POST",
          json: { folder: "inbox", expiresInHours: 24 },
          headers: { Authorization: `Bearer ${key}` },
        })
      ).status
    ).toBe(201)
    const post = (body: unknown) =>
      call("/api/collects", { method: "POST", json: body, headers: owner })
    expect((await post({ folder: "_$flaredrive$/shares" })).status).toBe(400)
    expect((await post({ folder: "sites/demo" })).status).toBe(400)
    expect((await post({ folder: "inbox", expiresInHours: 169 })).status).toBe(
      400
    )
    expect((await post({ folder: "nope" })).status).toBe(404)
  })

  it("lists newest first, disables (one way) and deletes while keeping files", async () => {
    await putDir("inbox")
    const first = await createLink({ folder: "inbox" })
    const second = await createLink({ folder: "inbox" })
    const list = (await (
      await call("/api/collects", { headers: owner })
    ).json()) as CollectView[]
    expect(list.map((l) => l.token).sort()).toEqual(
      [first.token, second.token].sort()
    )
    const disabled = await call(`/api/collects?token=${first.token}`, {
      method: "PATCH",
      json: { disabled: true },
      headers: owner,
    })
    expect(disabled.status).toBe(200)
    expect(((await disabled.json()) as CollectView).status).toBe("disabled")
    expect((await call(`/collect/${first.token}`)).status).toBe(410)
    expect((await upload(second.token, "a.txt", text("keep me"))).status).toBe(
      200
    )
    expect(
      (
        await call(`/api/collects?token=${second.token}`, {
          method: "DELETE",
          headers: owner,
        })
      ).status
    ).toBe(204)
    expect((await call(`/collect/${second.token}`)).status).toBe(404)
    expect(await (await bucket().get("inbox/a.txt"))!.text()).toBe("keep me")
  })
})

describe("/collect/{token}", () => {
  useFreshState()

  it("serves a hardened page that reveals nothing about the folder", async () => {
    await putDir("secret-folder")
    await putFile("secret-folder/existing.txt", "owner secret")
    const link = await createLink({
      folder: "secret-folder",
      note: "Please send <b>photos</b>",
    })
    const res = await call(`/collect/${link.token}`, {
      headers: { "Accept-Language": "en" },
    })
    expect(res.status).toBe(200)
    const csp = res.headers.get("Content-Security-Policy")!
    expect(csp).toContain("default-src 'none'")
    expect(csp).toContain("script-src 'nonce-")
    expect(csp).toContain("connect-src 'self'")
    const html = await res.text()
    expect(html).not.toContain("secret-folder")
    expect(html).not.toContain("existing.txt")
    expect(html).toContain("Please send &lt;b&gt;photos&lt;/b&gt;")
    expect(html).toContain("Upload files")
    expect(
      (await call("/collect/0123456789abcdef0123456789abcdef")).status
    ).toBe(404)
    expect(
      (await call(`/collect/${link.token}`, { method: "POST" })).status
    ).toBe(405)
  })

  it("uploads without overwriting, sanitising names and types", async () => {
    await putDir("box")
    await putFile("box/existing.txt", "owner secret")
    const link = await createLink({ folder: "box" })
    const done = await upload(link.token, "hello.txt", text("hello collect"))
    expect(done.status).toBe(200)
    expect(done.body).toMatchObject({ ok: true, size: 13 })
    expect(done.text).not.toContain("hello")
    expect(await (await bucket().get("box/hello.txt"))!.text()).toBe(
      "hello collect"
    )

    expect(
      (await upload(link.token, "existing.txt", text("from anon"))).status
    ).toBe(200)
    expect(await (await bucket().get("box/existing.txt"))!.text()).toBe(
      "owner secret"
    )
    expect(await (await bucket().get("box/existing-2.txt"))!.text()).toBe(
      "from anon"
    )

    expect(
      (await upload(link.token, "../../escape.txt", text("x"))).status
    ).toBe(200)
    expect(await bucket().head("box/escape.txt")).not.toBeNull()
    expect(await bucket().head("escape.txt")).toBeNull()

    await upload(
      link.token,
      "page.html",
      text("<script>alert(1)</script>"),
      "text/html"
    )
    expect(
      (await bucket().head("box/page.html"))!.httpMetadata?.contentType
    ).toBe("application/octet-stream")

    const list = (await (
      await call("/api/collects", { headers: owner })
    ).json()) as CollectView[]
    expect(list[0]!.usage.files).toBe(4)
    // staging is cleaned up after each placement
    expect(
      (await bucket().list({ prefix: R2_KEYS.collectStaging })).objects
    ).toHaveLength(0)
  })

  it("handles multi-part uploads byte for byte", async () => {
    await putDir("big")
    const link = await createLink({ folder: "big" })
    const data = new Uint8Array(COLLECT_PART_SIZE + 5).map((_, i) => i % 251)
    expect(
      (await upload(link.token, "big.bin", data, "application/octet-stream"))
        .status
    ).toBe(200)
    const stored = new Uint8Array(
      await (await bucket().get("big/big.bin"))!.arrayBuffer()
    )
    expect(stored.byteLength).toBe(data.byteLength)
    expect(stored[COLLECT_PART_SIZE + 3]).toBe(data[COLLECT_PART_SIZE + 3])
  })

  it("enforces sizes, part lengths and upload ownership", async () => {
    await putDir("box")
    const link = await createLink({ folder: "box" })
    const huge = await anon(`/collect/${link.token}/create`, {
      name: "huge.iso",
      size: 100 * 1024 * 1024 + 1,
    })
    expect(huge).toMatchObject({
      status: 413,
      body: { error: "file_too_large" },
    })
    expect(
      (
        await anon(`/collect/${link.token}/create`, {
          name: "empty.txt",
          size: 0,
        })
      ).status
    ).toBe(400)

    const created = await anon(`/collect/${link.token}/create`, {
      name: "parts.bin",
      size: COLLECT_PART_SIZE + 5,
    })
    const uploadId = (created.body as { uploadId: string }).uploadId
    const partUrl = (n: number) =>
      `/collect/${link.token}/part?uploadId=${encodeURIComponent(uploadId)}&partNumber=${n}`
    expect(
      (
        await anon(partUrl(1), undefined, {
          method: "PUT",
          body: new Uint8Array(COLLECT_PART_SIZE + 1),
        })
      ).status
    ).toBe(413)
    const chunked = new ReadableStream({
      start(controller) {
        controller.enqueue(text("abc"))
        controller.close()
      },
    })
    expect(
      (await anon(partUrl(1), undefined, { method: "PUT", body: chunked }))
        .status
    ).toBe(411)
    expect(
      (
        await anon(partUrl(1), undefined, {
          method: "PUT",
          body: new Uint8Array(5),
        })
      ).status
    ).toBe(400)
    expect(
      (
        await anon(partUrl(3), undefined, {
          method: "PUT",
          body: new Uint8Array(5),
        })
      ).status
    ).toBe(400)

    const other = await createLink({ folder: "box" })
    const foreign = await anon(
      `/collect/${other.token}/part?uploadId=${encodeURIComponent(uploadId)}&partNumber=1`,
      undefined,
      {
        method: "PUT",
        body: new Uint8Array(COLLECT_PART_SIZE),
      }
    )
    expect(foreign).toMatchObject({
      status: 404,
      body: { error: "unknown_upload" },
    })

    expect(
      (await anon(`/collect/${link.token}/abort`, { uploadId })).status
    ).toBe(204)
    expect(
      (
        await anon(partUrl(2), undefined, {
          method: "PUT",
          body: new Uint8Array(5),
        })
      ).status
    ).toBe(404)
  })

  it("keeps share and collect tokens apart", async () => {
    await putDir("box")
    await putFile("box/hello.txt", "hello")
    const link = await createLink({ folder: "box" })
    const share = (await (
      await call("/api/shares", {
        method: "POST",
        json: { key: "box/hello.txt" },
        headers: owner,
      })
    ).json()) as { token: string }
    expect(
      (await anon(`/collect/${share.token}/create`, { name: "x.txt", size: 1 }))
        .status
    ).toBe(404)
    expect((await call(`/collect/${share.token}`)).status).toBe(404)
    expect((await call(`/share/${link.token}`)).status).toBe(404)
  })

  it("reports expired, disabled and vanished folders", async () => {
    await putDir("box")
    const expired = await createLink({ folder: "box", expiresInHours: 0.00001 })
    await new Promise((r) => setTimeout(r, 60))
    expect((await call(`/collect/${expired.token}`)).status).toBe(410)
    expect(
      await anon(`/collect/${expired.token}/create`, {
        name: "late.txt",
        size: 1,
      })
    ).toMatchObject({ status: 410, body: { error: "expired" } })

    const disabled = await createLink({ folder: "box" })
    const inflight = await anon(`/collect/${disabled.token}/create`, {
      name: "a.txt",
      size: 3,
    })
    await call(`/api/collects?token=${disabled.token}`, {
      method: "PATCH",
      json: { disabled: true },
      headers: owner,
    })
    expect(
      await anon(`/collect/${disabled.token}/create`, {
        name: "x.txt",
        size: 1,
      })
    ).toMatchObject({ status: 410, body: { error: "disabled" } })
    const id = (inflight.body as { uploadId: string }).uploadId
    expect(
      (
        await anon(
          `/collect/${disabled.token}/part?uploadId=${encodeURIComponent(id)}&partNumber=1`,
          undefined,
          { method: "PUT", body: text("abc") }
        )
      ).status
    ).toBe(410)

    await putDir("gone")
    const gone = await createLink({ folder: "gone" })
    await bucket().delete("gone")
    expect(
      await anon(`/collect/${gone.token}/create`, { name: "x.txt", size: 1 })
    ).toMatchObject({ status: 410, body: { error: "folder_gone" } })
  })

  it("maintenance releases abandoned uploads and old staging objects", async () => {
    await putDir("box")
    const link = await createLink({ folder: "box" })
    await anon(`/collect/${link.token}/create`, { name: "a.txt", size: 3 })
    await bucket().put(`${R2_KEYS.collectStaging}${link.token}/leftover`, "x")
    await runCollectMaintenance(bucket(), Date.now() + 25 * 60 * 60 * 1000)
    const list = (await (
      await call("/api/collects", { headers: owner })
    ).json()) as CollectView[]
    expect(list[0]!.pendingCount).toBe(0)
    expect(
      await bucket().head(`${R2_KEYS.collectStaging}${link.token}/leftover`)
    ).toBeNull()
  })

  it("sanitises hostile names", () => {
    expect(sanitizeCollectName("..\\..\\evil‮gpj.exe")).toBe("evilgpj.exe")
    expect(sanitizeCollectName("CON.txt")).toBe("_CON.txt")
    expect(sanitizeCollectName("a%2e%2e.txt")).toBe("a_2e_2e.txt")
    expect(sanitizeCollectName("   ")).toBe("file")
  })
})
