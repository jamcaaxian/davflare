import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import type { HostedImage, ImagesListResponse } from "@shared/api/images"
import { R2_KEYS } from "@shared/constants"
import { saveFeatureFlags } from "../core/flags"
import { DEFAULT_FEATURE_FLAGS } from "@shared/api/config"
import { serveImageHost } from "../services/images"
import {
  bucket,
  call,
  createToken,
  ownerBasic,
  useFreshState,
} from "../test/helpers"

const owner = { Authorization: ownerBasic() }
const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
  ),
  (c) => c.charCodeAt(0)
)

async function uploadImage(body: BodyInit, headers: Record<string, string>) {
  return call("/api/images", {
    method: "POST",
    body,
    headers: { ...owner, ...headers },
  })
}

describe("/api/images", () => {
  useFreshState()

  it("uploads raw bodies and multipart files, lists newest first", async () => {
    const raw = await uploadImage(PNG, {
      "X-File-Name": encodeURIComponent("截图 1.png"),
      "Content-Type": "image/png",
    })
    expect(raw.status).toBe(201)
    const first = (await raw.json()) as HostedImage
    expect(first.id).toMatch(/^[0-9a-f]{32}$/)
    expect(first).toMatchObject({
      name: "截图 1.png",
      contentType: "image/png",
      size: PNG.byteLength,
    })
    expect(first.url).toBe(`https://sites.test/i/${first.id}`)
    expect(first.markdown).toBe(`![](https://sites.test/i/${first.id})`)

    const form = new FormData()
    form.append("file", new File([PNG], "logo.svg", { type: "image/svg+xml" }))
    const multipart = await call("/api/images", {
      method: "POST",
      body: form,
      headers: owner,
    })
    expect(multipart.status).toBe(201)
    const stored = await bucket().head(
      `${R2_KEYS.images}${((await multipart.json()) as HostedImage).id}`
    )
    expect(stored?.customMetadata).toMatchObject({
      name: "logo.svg",
      contentType: "image/svg+xml",
    })

    const list = (await (
      await call("/api/images", { headers: owner })
    ).json()) as ImagesListResponse
    expect(list.sitesHost).toBe("sites.test")
    expect(list.images).toHaveLength(2)
  })

  it("validates uploads with the legacy messages", async () => {
    const empty = await uploadImage(new Uint8Array(), {
      "X-File-Name": "a.png",
      "Content-Type": "image/png",
    })
    expect(empty.status).toBe(400)
    expect(await empty.text()).toBe("空文件")
    const notImage = await uploadImage("hello", {
      "X-File-Name": "a.txt",
      "Content-Type": "text/plain",
    })
    expect(notImage.status).toBe(400)
    expect(await notImage.text()).toBe("仅支持图片文件")
    const big = await uploadImage(new Uint8Array(20 * 1024 * 1024 + 1), {
      "X-File-Name": "a.png",
      "Content-Type": "image/png",
    })
    expect(big.status).toBe(413)
    expect((await call("/api/images")).status).toBe(401)
  })

  it("deletes by id and 404s while the image host is off", async () => {
    const image = (await (
      await uploadImage(PNG, {
        "X-File-Name": "a.png",
        "Content-Type": "image/png",
      })
    ).json()) as HostedImage
    expect(
      (await call("/api/images?id=nope", { method: "DELETE", headers: owner }))
        .status
    ).toBe(400)
    const deleted = await call(`/api/images?id=${image.id}`, {
      method: "DELETE",
      headers: owner,
    })
    expect(await deleted.json()).toEqual({ id: image.id, deleted: true })
    expect(
      (
        await call(`/api/images?id=${image.id}`, {
          method: "DELETE",
          headers: owner,
        })
      ).status
    ).toBe(404)

    await saveFeatureFlags(env.BUCKET, {
      ...DEFAULT_FEATURE_FLAGS,
      imageHost: false,
    })
    expect((await call("/api/images", { headers: owner })).status).toBe(404)
  })

  it("serves the owner preview channel and keeps root tokens out", async () => {
    const image = (await (
      await uploadImage(PNG, {
        "X-File-Name": "a.png",
        "Content-Type": "image/png",
      })
    ).json()) as HostedImage
    const raw = await call(`/api/images/${image.id}/raw`, { headers: owner })
    expect(raw.status).toBe(200)
    expect(raw.headers.get("Cache-Control")).toBe(
      "private, max-age=31536000, immutable"
    )
    expect(new Uint8Array(await raw.arrayBuffer())).toEqual(PNG)
    const { key } = await createToken({ name: "root", root: "team" })
    expect(
      (
        await call("/api/images", {
          headers: { Authorization: `Bearer ${key}` },
        })
      ).status
    ).toBe(403)
  })
})

describe("serveImageHost", () => {
  useFreshState()

  it("serves public bytes with hardening, conditional requests and HEAD", async () => {
    const image = (await (
      await uploadImage(PNG, {
        "X-File-Name": "a.png",
        "Content-Type": "image/png",
      })
    ).json()) as HostedImage
    const url = `https://sites.test/i/${image.id}`
    const res = await serveImageHost(new Request(url), env, image.id)
    expect(res.status).toBe(200)
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff")
    expect(res.headers.get("Cache-Control")).toContain("immutable")
    const etag = res.headers.get("ETag")!
    await res.arrayBuffer()
    const again = await serveImageHost(
      new Request(url, { headers: { "If-None-Match": etag } }),
      env,
      image.id
    )
    expect(again.status).toBe(304)
    const head = await serveImageHost(
      new Request(url, { method: "HEAD" }),
      env,
      image.id
    )
    expect(head.status).toBe(200)
    expect(await head.text()).toBe("")
    expect(
      (
        await serveImageHost(
          new Request(`https://sites.test/i/${"0".repeat(32)}`),
          env,
          "0".repeat(32)
        )
      ).status
    ).toBe(404)
  })

  it("downloads SVG instead of rendering it", async () => {
    const svg = (await (
      await uploadImage("<svg xmlns='http://www.w3.org/2000/svg'/>", {
        "X-File-Name": "x.svg",
        "Content-Type": "image/svg+xml",
      })
    ).json()) as HostedImage
    const res = await serveImageHost(
      new Request(`https://sites.test/i/${svg.id}`),
      env,
      svg.id
    )
    expect(res.headers.get("Content-Disposition")).toMatch(/^attachment/)
    expect(res.headers.get("Content-Security-Policy")).toBe("sandbox")
  })

  it("404s while the image host is off", async () => {
    const image = (await (
      await uploadImage(PNG, {
        "X-File-Name": "a.png",
        "Content-Type": "image/png",
      })
    ).json()) as HostedImage
    await saveFeatureFlags(env.BUCKET, {
      ...DEFAULT_FEATURE_FLAGS,
      imageHost: false,
    })
    expect(
      (
        await serveImageHost(
          new Request(`https://sites.test/i/${image.id}`),
          env,
          image.id
        )
      ).status
    ).toBe(404)
  })
})
