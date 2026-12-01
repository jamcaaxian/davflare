import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import {
  SERVER_THUMB_MAX_BYTES,
  unquoteEtag,
  type ThumbGenerateResponse,
} from "@shared/api/thumbs"
import { HttpError } from "../core/http"
import { generateServerThumbs, thumbKey } from "../services/thumbs"
import {
  call,
  createToken,
  ownerBasic,
  putFile,
  useFreshState,
} from "../test/helpers"
import { edgeCacheKey } from "./thumbs"

const owner = { Authorization: ownerBasic() }

/** A real (solid colour) RGB PNG, so the local Images binding has pixels to resize. */
async function png(width: number, height: number): Promise<Uint8Array> {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (bytes: Uint8Array) => {
    let c = 0xffffffff
    for (const byte of bytes) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const u32 = (value: number) => [
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ]
  const chunk = (type: string, data: Uint8Array) => {
    const body = new Uint8Array(
      [...type].map((ch) => ch.charCodeAt(0)).concat([...data])
    )
    return new Uint8Array([...u32(data.length), ...body, ...u32(crc(body))])
  }
  const raw = new Uint8Array(height * (1 + width * 3))
  for (let y = 0; y < height; y++) {
    const row = y * (1 + width * 3)
    for (let x = 0; x < width; x++) raw.set([240, 120, 40], row + 1 + x * 3)
  }
  const zlib = new Uint8Array(
    await new Response(
      new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))
    ).arrayBuffer()
  )
  const header = new Uint8Array([...u32(width), ...u32(height), 8, 2, 0, 0, 0])
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", zlib),
    chunk("IEND", new Uint8Array()),
  ]
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

async function seedPhoto(
  key: string,
  width = 2400,
  height = 1200
): Promise<string> {
  const object = await putFile(key, await png(width, height), {
    httpMetadata: { contentType: "image/png" },
  })
  return unquoteEtag(object!.httpEtag)
}

function generate(
  body: Record<string, unknown>,
  headers: Record<string, string> = owner
) {
  return call("/api/thumbs/generate", { method: "POST", json: body, headers })
}

describe("POST /api/thumbs/generate", () => {
  useFreshState()

  it("builds both sizes from the original and stores them like client thumbnails", async () => {
    const etag = await seedPhoto("Trips/wide.png")
    const res = await generate({ key: "Trips/wide.png", etag })
    expect(res.status).toBe(200)
    const body = (await res.json()) as ThumbGenerateResponse
    expect(body).toEqual({
      etag,
      generated: true,
      view: { width: 1920, height: 960 },
      grid: { width: 480, height: 240 },
      display: { width: 2400, height: 1200 },
    })

    const view = await env.BUCKET.head(thumbKey(etag, "view"))
    expect(view?.httpMetadata?.contentType).toBe("image/webp")
    expect(view?.customMetadata).toMatchObject({
      w: "1920",
      h: "960",
      src: "Trips/wide.png",
      ow: "2400",
      oh: "1200",
    })
    const grid = await call(`/api/thumbs/${etag}/grid`, { headers: owner })
    expect(grid.status).toBe(200)
    expect(grid.headers.get("X-Thumb-Width")).toBe("480")

    // Already there: nothing is transformed again (no quota spent).
    const again = (await (
      await generate({ key: "Trips/wide.png" })
    ).json()) as ThumbGenerateResponse
    expect(again).toMatchObject({
      generated: false,
      view: { width: 1920, height: 960 },
      display: { width: 2400, height: 1200 },
    })
  })

  it("never enlarges small photos", async () => {
    const etag = await seedPhoto("small.png", 300, 200)
    const body = (await (
      await generate({ key: "small.png" })
    ).json()) as ThumbGenerateResponse
    expect(body).toMatchObject({
      etag,
      view: { width: 300, height: 200 },
      grid: { width: 300, height: 200 },
    })
  })

  it("answers why the browser should do it instead", async () => {
    const etag = await seedPhoto("a.png")
    expect(
      (await generate({ key: "a.png", etag: "0123456789abcdef" })).status
    ).toBe(409)
    expect((await generate({ key: "missing.png" })).status).toBe(404)
    // Internal keys never pass path validation (same as every other file endpoint).
    expect((await generate({ key: "_$flaredrive$/config.json" })).status).toBe(
      400
    )
    await putFile("notes.txt", "text")
    expect((await generate({ key: "notes.txt" })).status).toBe(415)
    await putFile("clip.mp4", "video", {
      httpMetadata: { contentType: "video/mp4" },
    })
    expect((await generate({ key: "clip.mp4" })).status).toBe(415)
    await putFile("raw.dng", "raw")
    expect((await generate({ key: "raw.dng" })).status).toBe(415)
    await putFile("huge.jpg", new Uint8Array(SERVER_THUMB_MAX_BYTES + 1), {
      httpMetadata: { contentType: "image/jpeg" },
    })
    expect((await generate({ key: "huge.jpg" })).status).toBe(413)
    await putFile("broken.jpg", "not a jpeg", {
      httpMetadata: { contentType: "image/jpeg" },
    })
    expect((await generate({ key: "broken.jpg" })).status).toBe(422)
    expect((await generate({})).status).toBe(400)
    expect(etag).toBeTruthy()
  })

  it("needs a writable api principal inside its root", async () => {
    await seedPhoto("Photos/in.png")
    await seedPhoto("Other/out.png", 64, 64)
    expect((await generate({ key: "Photos/in.png" }, {})).status).toBe(401)
    const { key } = await createToken({
      name: "photos",
      scopes: ["api"],
      root: "Photos",
    })
    expect(
      (
        await generate(
          { key: "Other/out.png" },
          { Authorization: `Bearer ${key}` }
        )
      ).status
    ).toBe(403)
    expect(
      (
        await generate(
          { key: "Photos/in.png" },
          { Authorization: `Bearer ${key}` }
        )
      ).status
    ).toBe(200)
    const { key: readOnly } = await createToken({
      name: "ro",
      scopes: ["api"],
      readOnly: true,
    })
    expect(
      (
        await generate(
          { key: "Photos/in.png" },
          { Authorization: `Bearer ${readOnly}` }
        )
      ).status
    ).toBe(403)
  })

  it("maps Images failures: quota spent → 503, anything else → 422, no binding → 503", async () => {
    await seedPhoto("q.png", 64, 64)
    const failing = (code: number) =>
      ({
        info: async () => ({
          format: "image/png",
          fileSize: 1,
          width: 64,
          height: 64,
        }),
        input: () => ({
          transform() {
            return this
          },
          output: async () => {
            throw Object.assign(new Error(`ERROR ${code}`), { code })
          },
        }),
      }) as unknown as ImagesBinding
    const status = async (images: ImagesBinding | undefined) => {
      try {
        await generateServerThumbs(
          { BUCKET: env.BUCKET, IMAGES: images },
          "q.png"
        )
        return 200
      } catch (error) {
        return (error as HttpError).status
      }
    }
    expect(await status(failing(9422))).toBe(503)
    expect(await status(failing(9412))).toBe(422)
    expect(await status(undefined)).toBe(503)
  })
})

describe("thumbnail edge cache", () => {
  useFreshState()

  it("serves repeat reads from the colo cache, still behind authentication", async () => {
    const etag = await seedPhoto("c.png", 64, 64)
    expect((await generate({ key: "c.png" })).status).toBe(200)
    const first = await call(`/api/thumbs/${etag}/grid`, { headers: owner })
    expect(first.status).toBe(200)
    expect(first.headers.get("Cache-Control")).toBe(
      "private, max-age=31536000, immutable"
    )
    const bytes = new Uint8Array(await first.arrayBuffer())

    // The cache write happens after the response (waitUntil): wait for it.
    for (
      let i = 0;
      i < 50 &&
      !(await caches.default.match(
        edgeCacheKey("https://drive.test", etag, "grid")
      ));
      i++
    ) {
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    await env.BUCKET.delete(thumbKey(etag, "grid"))

    const cached = await call(`/api/thumbs/${etag}/grid`, { headers: owner })
    expect(cached.status).toBe(200)
    expect(cached.headers.get("Cache-Control")).toBe(
      "private, max-age=31536000, immutable"
    )
    expect(new Uint8Array(await cached.arrayBuffer())).toEqual(bytes)
    expect(
      (
        await call(`/api/thumbs/${etag}/grid`, {
          method: "HEAD",
          headers: owner,
        })
      ).status
    ).toBe(200)
    const revalidated = await call(`/api/thumbs/${etag}/grid`, {
      headers: { ...owner, "If-None-Match": cached.headers.get("ETag")! },
    })
    expect(revalidated.status).toBe(304)
    expect((await call(`/api/thumbs/${etag}/grid`)).status).toBe(401)
  })
})
