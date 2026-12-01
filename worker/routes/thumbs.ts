/**
 * `GET`/`HEAD`/`PUT /api/thumbs/:etag/:size` and `POST /api/thumbs/generate` — v2 thumbnails
 * (contract: shared/api/thumbs.ts). Thumbnails are private (owner/token only) but immutable: the URL
 * is addressed by the source object's ETag, so a changed file simply gets a new URL.
 *
 * Reads go through the colo's Cache API after authentication: a thumbnail fetched once from R2 (in
 * APAC) is served from the visitor's colo next time — another device, a cleared browser cache.
 * Entries live under a path nothing routes to, are stored `public` (the Cache API skips `private`
 * responses) and leave the Worker `private`.
 */
import {
  THUMB_CONTENT_TYPES,
  THUMB_HEIGHT_HEADER,
  THUMB_MAX_DIMENSION,
  THUMB_SOURCE_HEADER,
  THUMB_WIDTH_HEADER,
  isThumbEtag,
  isThumbSize,
  unquoteEtag,
  type ThumbSize,
} from "@shared/api/thumbs"
import { THUMB_MAX_BYTES } from "@shared/constants"
import { normalizeFileKey } from "@shared/paths"
import { assertWithinRoot, requireScope, requireWritable } from "../core/auth"
import {
  badRequest,
  expectKey,
  HttpError,
  json,
  noContent,
  notFound,
} from "../core/http"
import { isRecord, readJson, stringField } from "../core/validate"
import { createRouter } from "../hono"
import { generateServerThumbs, readThumb, writeThumb } from "../services/thumbs"

export const thumbsRoutes = createRouter()

const CACHE_CONTROL = "private, max-age=31536000, immutable"
const EDGE_CACHE_CONTROL = "public, max-age=31536000, immutable"

function edgeCache(): Cache | null {
  return typeof caches === "undefined" ? null : caches.default
}

/** Exported for tests, which drop entries when they wipe the bucket. */
export function edgeCacheKey(
  requestUrl: string,
  etag: string,
  size: ThumbSize
): Request {
  return new Request(
    new URL(`/__edge-cache/thumbs/v2/${etag}/${size}`, requestUrl)
  )
}

/** A cached entry as this caller's response: private again, 304 when their copy is current. */
function fromEdgeCache(cached: Response, request: Request): Response {
  const headers = new Headers(cached.headers)
  headers.set("Cache-Control", CACHE_CONTROL)
  const etag = headers.get("ETag")
  if (etag && request.headers.get("If-None-Match") === etag) {
    headers.delete("Content-Length")
    return new Response(null, { status: 304, headers })
  }
  return new Response(request.method === "HEAD" ? null : cached.body, {
    status: 200,
    headers,
  })
}

function parseParams(
  etagParam: string,
  sizeParam: string
): { etag: string; size: ThumbSize } {
  const etag = unquoteEtag(etagParam)
  if (!isThumbEtag(etag)) throw badRequest("Invalid etag", "invalid_etag")
  if (!isThumbSize(sizeParam))
    throw badRequest("Invalid thumbnail size", "invalid_size")
  return { etag, size: sizeParam }
}

function parseDimension(raw: string | undefined, name: string): number {
  const value = Number(raw)
  if (
    !raw ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > THUMB_MAX_DIMENSION
  ) {
    throw badRequest(
      `${name} must be an integer between 1 and ${THUMB_MAX_DIMENSION}`,
      "invalid_dimensions"
    )
  }
  return value
}

thumbsRoutes.on(["GET", "HEAD"], "/:etag/:size", async (c) => {
  requireScope(c.get("principal"), "api")
  const { etag, size } = parseParams(c.req.param("etag"), c.req.param("size"))
  const cache = edgeCache()
  const cacheKey = edgeCacheKey(c.req.url, etag, size)
  const cached = cache ? await cache.match(cacheKey) : undefined
  if (cached) return fromEdgeCache(cached, c.req.raw)

  const object = await readThumb(c.env.BUCKET, etag, size, c.req.raw.headers)
  if (!object) throw notFound("Thumbnail not generated", "not_found")

  const headers = new Headers({
    "Cache-Control": CACHE_CONTROL,
    ETag: object.httpEtag,
    "Content-Type": object.httpMetadata?.contentType || "image/webp",
    "X-Content-Type-Options": "nosniff",
  })
  if (object.customMetadata?.w)
    headers.set(THUMB_WIDTH_HEADER, object.customMetadata.w)
  if (object.customMetadata?.h)
    headers.set(THUMB_HEIGHT_HEADER, object.customMetadata.h)

  // get() with onlyIf (If-None-Match) returns the object without a body when it is unchanged.
  if (!("body" in object)) return new Response(null, { status: 304, headers })
  headers.set("Content-Length", String(object.size))
  if (c.req.method === "HEAD")
    return new Response(null, { status: 200, headers })

  if (!cache) return new Response(object.body, { status: 200, headers })
  const [forCaller, forCache] = object.body.tee()
  const stored = new Headers(headers)
  stored.set("Cache-Control", EDGE_CACHE_CONTROL)
  c.executionCtx.waitUntil(
    cache
      .put(cacheKey, new Response(forCache, { headers: stored }))
      .catch(() => undefined)
  )
  return new Response(forCaller, { status: 200, headers })
})

thumbsRoutes.post("/generate", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  requireWritable(principal)
  const body = await readJson(c.req.raw, 8 * 1024)
  const rawKey = isRecord(body) ? stringField(body, "key") : undefined
  if (!rawKey) throw badRequest("key is required", "invalid_key")
  const key = expectKey(normalizeFileKey(rawKey))
  assertWithinRoot(principal, key)
  const etag = isRecord(body) ? stringField(body, "etag") : undefined
  return json(await generateServerThumbs(c.env, key, etag))
})

thumbsRoutes.put("/:etag/:size", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  requireWritable(principal)
  const { etag, size } = parseParams(c.req.param("etag"), c.req.param("size"))

  const contentType = (c.req.header("Content-Type") ?? "")
    .split(";")[0]!
    .trim()
    .toLowerCase()
  if (!THUMB_CONTENT_TYPES.includes(contentType)) {
    throw new HttpError(
      415,
      "unsupported_media_type",
      "Thumbnails must be WebP, JPEG or PNG"
    )
  }
  const declared = Number(c.req.header("Content-Length") ?? "")
  if (Number.isFinite(declared) && declared > THUMB_MAX_BYTES) {
    throw new HttpError(413, "payload_too_large", "Thumbnail too large")
  }
  const w = parseDimension(c.req.header(THUMB_WIDTH_HEADER), THUMB_WIDTH_HEADER)
  const h = parseDimension(
    c.req.header(THUMB_HEIGHT_HEADER),
    THUMB_HEIGHT_HEADER
  )

  // The source file: optional for the owner, required for tokens (it is how their root applies).
  const rawSource = c.req.header(THUMB_SOURCE_HEADER)
  let src: string | undefined
  if (rawSource) {
    src = expectKey(normalizeFileKey(decodeURIComponent(rawSource)))
    assertWithinRoot(principal, src)
  } else if (principal.kind === "token") {
    throw badRequest(`${THUMB_SOURCE_HEADER} is required`, "source_required")
  }
  if (src) {
    const head = await c.env.BUCKET.head(src)
    if (!head || unquoteEtag(head.httpEtag) !== etag) {
      throw new HttpError(
        409,
        "stale_source",
        "The source file changed; regenerate the thumbnail"
      )
    }
  }

  const body = await c.req.raw.arrayBuffer()
  if (body.byteLength === 0) throw badRequest("Empty thumbnail", "empty_body")
  if (body.byteLength > THUMB_MAX_BYTES)
    throw new HttpError(413, "payload_too_large", "Thumbnail too large")

  await writeThumb(c.env.BUCKET, etag, size, body, contentType, { w, h, src })
  return noContent()
})
