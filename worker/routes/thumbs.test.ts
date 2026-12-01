import { describe, expect, it } from "vitest"
import { THUMB_MAX_BYTES } from "@shared/constants"
import { unquoteEtag } from "@shared/api/thumbs"
import {
  bucket,
  call,
  createToken,
  login,
  ORIGIN,
  ownerBasic,
  putFile,
  useFreshState,
} from "../test/helpers"
import { thumbKey } from "../services/thumbs"

const PIXELS = new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4]) // stand-in bytes; the Worker never decodes

function put(
  etag: string,
  size: string,
  headers: Record<string, string>,
  body: BodyInit = PIXELS
) {
  return call(`/api/thumbs/${etag}/${size}`, {
    method: "PUT",
    body,
    headers: {
      "Content-Type": "image/webp",
      "X-Thumb-Width": "480",
      "X-Thumb-Height": "320",
      ...headers,
    },
  })
}

async function sourceEtag(key: string, body = "photo-bytes"): Promise<string> {
  const object = await putFile(key, body, {
    httpMetadata: { contentType: "image/jpeg" },
  })
  return unquoteEtag(object!.httpEtag)
}

describe("/api/thumbs", () => {
  useFreshState()

  it("requires authentication and answers 404 until generated", async () => {
    expect((await call("/api/thumbs/abcdef0123456789/grid")).status).toBe(401)
    const res = await call("/api/thumbs/abcdef0123456789/grid", {
      headers: { Authorization: ownerBasic() },
    })
    expect(res.status).toBe(404)
  })

  it("stores and serves an immutable private thumbnail", async () => {
    const etag = await sourceEtag("Photos/a.jpg")
    const owner = { Authorization: ownerBasic() }
    expect(
      (await put(etag, "grid", { ...owner, "X-Source-Key": "Photos/a.jpg" }))
        .status
    ).toBe(204)

    const stored = await bucket().head(thumbKey(etag, "grid"))
    expect(stored?.customMetadata).toEqual({
      w: "480",
      h: "320",
      src: "Photos/a.jpg",
    })

    const res = await call(`/api/thumbs/${etag}/grid`, { headers: owner })
    expect(res.status).toBe(200)
    expect(res.headers.get("Content-Type")).toBe("image/webp")
    expect(res.headers.get("Cache-Control")).toBe(
      "private, max-age=31536000, immutable"
    )
    expect(res.headers.get("X-Thumb-Width")).toBe("480")
    expect(res.headers.get("X-Thumb-Height")).toBe("320")
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PIXELS)

    // Quoted etags in the URL are accepted (ListItem.etag is quoted).
    expect(
      (
        await call(`/api/thumbs/${encodeURIComponent(`"${etag}"`)}/grid`, {
          headers: owner,
        })
      ).status
    ).toBe(200)

    const head = await call(`/api/thumbs/${etag}/grid`, {
      method: "HEAD",
      headers: owner,
    })
    expect(head.status).toBe(200)
    expect(head.headers.get("Content-Length")).toBe(String(PIXELS.byteLength))

    const again = await call(`/api/thumbs/${etag}/grid`, {
      headers: { ...owner, "If-None-Match": res.headers.get("ETag")! },
    })
    expect(again.status).toBe(304)
  })

  it("validates size, etag, dimensions, type and length", async () => {
    const owner = { Authorization: ownerBasic() }
    expect((await put("abcdef0123456789", "huge", owner)).status).toBe(400)
    expect((await put("bad etag!", "grid", owner)).status).toBe(400)
    expect(
      (
        await put("abcdef0123456789", "grid", {
          ...owner,
          "X-Thumb-Width": "0",
        })
      ).status
    ).toBe(400)
    expect(
      (
        await put("abcdef0123456789", "grid", {
          ...owner,
          "Content-Type": "image/svg+xml",
        })
      ).status
    ).toBe(415)
    expect(
      (await put("abcdef0123456789", "grid", owner, new Uint8Array(0))).status
    ).toBe(400)
    const tooBig = await put(
      "abcdef0123456789",
      "view",
      owner,
      new Uint8Array(THUMB_MAX_BYTES + 1)
    )
    expect(tooBig.status).toBe(413)
  })

  it("rejects a thumbnail for content the source no longer has", async () => {
    const etag = await sourceEtag("Photos/b.jpg")
    await putFile("Photos/b.jpg", "edited", {
      httpMetadata: { contentType: "image/jpeg" },
    })
    const res = await put(etag, "grid", {
      Authorization: ownerBasic(),
      "X-Source-Key": "Photos/b.jpg",
    })
    expect(res.status).toBe(409)
  })

  it("protects sessions with an origin check", async () => {
    const etag = await sourceEtag("c.jpg")
    const cookie = await login()
    expect((await put(etag, "grid", { Cookie: cookie })).status).toBe(403)
    expect(
      (await put(etag, "grid", { Cookie: cookie, Origin: ORIGIN })).status
    ).toBe(204)
    expect((await call(`/api/thumbs/${etag}/grid`, { cookie })).status).toBe(
      200
    )
  })

  it("lets api tokens read, and writable tokens write inside their root with a source", async () => {
    const inside = await sourceEtag("Photos/in.jpg", "in")
    const outside = await sourceEtag("Other/out.jpg", "out")
    const { key } = await createToken({
      name: "photos",
      scopes: ["api"],
      root: "Photos",
    })
    const bearer = { Authorization: `Bearer ${key}` }

    expect((await put(inside, "grid", bearer)).status).toBe(400) // X-Source-Key required
    expect(
      (
        await put(outside, "grid", {
          ...bearer,
          "X-Source-Key": "Other/out.jpg",
        })
      ).status
    ).toBe(403)
    expect(
      (
        await put(inside, "grid", {
          ...bearer,
          "X-Source-Key": "Photos/in.jpg",
        })
      ).status
    ).toBe(204)
    expect(
      (await call(`/api/thumbs/${inside}/grid`, { headers: bearer })).status
    ).toBe(200)

    const { key: readOnly } = await createToken({
      name: "ro",
      scopes: ["api"],
      readOnly: true,
    })
    const denied = await put(inside, "view", {
      Authorization: `Bearer ${readOnly}`,
      "X-Source-Key": "Photos/in.jpg",
    })
    expect(denied.status).toBe(403)

    const { key: webdavOnly } = await createToken({
      name: "dav",
      scopes: ["webdav"],
      kind: "device",
    })
    expect(
      (
        await call(`/api/thumbs/${inside}/grid`, {
          headers: { Authorization: `Bearer ${webdavOnly}` },
        })
      ).status
    ).toBe(403)
  })
})
