/**
 * `GET`/`HEAD`/`PUT /api/thumbs/:etag/:size` — v2 thumbnails (contract: shared/api/thumbs.ts).
 * Thumbnails are private (owner/token only) but immutable: the URL is addressed by the source
 * object's ETag, so a changed file simply gets a new URL.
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
import { badRequest, expectKey, HttpError, noContent, notFound } from "../core/http"
import { createRouter } from "../hono"
import { readThumb, writeThumb } from "../services/thumbs"

export const thumbsRoutes = createRouter()

const CACHE_CONTROL = "private, max-age=31536000, immutable"

function parseParams(etagParam: string, sizeParam: string): { etag: string; size: ThumbSize } {
  const etag = unquoteEtag(etagParam)
  if (!isThumbEtag(etag)) throw badRequest("Invalid etag", "invalid_etag")
  if (!isThumbSize(sizeParam)) throw badRequest("Invalid thumbnail size", "invalid_size")
  return { etag, size: sizeParam }
}

function parseDimension(raw: string | undefined, name: string): number {
  const value = Number(raw)
  if (!raw || !Number.isInteger(value) || value < 1 || value > THUMB_MAX_DIMENSION) {
    throw badRequest(`${name} must be an integer between 1 and ${THUMB_MAX_DIMENSION}`, "invalid_dimensions")
  }
  return value
}

thumbsRoutes.on(["GET", "HEAD"], "/:etag/:size", async (c) => {
  requireScope(c.get("principal"), "api")
  const { etag, size } = parseParams(c.req.param("etag"), c.req.param("size"))
  const object = await readThumb(c.env.BUCKET, etag, size, c.req.raw.headers)
  if (!object) throw notFound("Thumbnail not generated", "not_found")

  const headers = new Headers({
    "Cache-Control": CACHE_CONTROL,
    ETag: object.httpEtag,
    "Content-Type": object.httpMetadata?.contentType || "image/webp",
    "X-Content-Type-Options": "nosniff",
  })
  if (object.customMetadata?.w) headers.set(THUMB_WIDTH_HEADER, object.customMetadata.w)
  if (object.customMetadata?.h) headers.set(THUMB_HEIGHT_HEADER, object.customMetadata.h)

  // get() with onlyIf (If-None-Match) returns the object without a body when it is unchanged.
  if (!("body" in object)) return new Response(null, { status: 304, headers })
  headers.set("Content-Length", String(object.size))
  return new Response(c.req.method === "HEAD" ? null : object.body, { status: 200, headers })
})

thumbsRoutes.put("/:etag/:size", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  requireWritable(principal)
  const { etag, size } = parseParams(c.req.param("etag"), c.req.param("size"))

  const contentType = (c.req.header("Content-Type") ?? "").split(";")[0]!.trim().toLowerCase()
  if (!THUMB_CONTENT_TYPES.includes(contentType)) {
    throw new HttpError(415, "unsupported_media_type", "Thumbnails must be WebP, JPEG or PNG")
  }
  const declared = Number(c.req.header("Content-Length") ?? "")
  if (Number.isFinite(declared) && declared > THUMB_MAX_BYTES) {
    throw new HttpError(413, "payload_too_large", "Thumbnail too large")
  }
  const w = parseDimension(c.req.header(THUMB_WIDTH_HEADER), THUMB_WIDTH_HEADER)
  const h = parseDimension(c.req.header(THUMB_HEIGHT_HEADER), THUMB_HEIGHT_HEADER)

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
      throw new HttpError(409, "stale_source", "The source file changed; regenerate the thumbnail")
    }
  }

  const body = await c.req.raw.arrayBuffer()
  if (body.byteLength === 0) throw badRequest("Empty thumbnail", "empty_body")
  if (body.byteLength > THUMB_MAX_BYTES) throw new HttpError(413, "payload_too_large", "Thumbnail too large")

  await writeThumb(c.env.BUCKET, etag, size, body, contentType, { w, h, src })
  return noContent()
})
