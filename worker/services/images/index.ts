/**
 * Image host service. Consumers: `/api/images` (worker/routes/images.ts), the SITES_HOST
 * dispatcher (`GET|HEAD /i/{id}`, sites slice) and MCP image_* tools (wave 3).
 *
 * Objects (legacy, unchanged): `_$flaredrive$/img/{32hex}` with `customMetadata { name, contentType }`.
 * Ids are random (not the file name), so public URLs are unguessable and immutable.
 */
import {
  HOSTED_IMAGE_TYPES,
  IMAGE_MAX_BYTES,
  type HostedImage,
} from "@shared/api/images"
import { R2_KEYS } from "@shared/constants"
import { loadFeatureFlags } from "../../core/flags"
import { featureDisabled, HttpError } from "../../core/http"
import { normalizeSitesHost } from "../../core/hosts"
import { randomHex } from "../../core/security"
import type { Env } from "../../env"

const IMAGE_ID_RE = /^[a-f0-9]{32}$/
const ALLOWED_TYPES = new Set<string>(HOSTED_IMAGE_TYPES)

const EXTENSION_TYPES: Record<string, string> = {
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  ico: "image/x-icon",
}

export function imageObjectKey(id: string): string {
  return `${R2_KEYS.images}${id}`
}

export function createImageId(): string {
  return randomHex(16)
}

export function isImageId(id: unknown): id is string {
  return typeof id === "string" && IMAGE_ID_RE.test(id)
}

export function isSvg(contentType: string, filename?: string): boolean {
  const type = (contentType || "").toLowerCase()
  return (
    type.includes("image/svg") ||
    type.includes("svg+xml") ||
    Boolean(filename?.toLowerCase().endsWith(".svg"))
  )
}

/** Allowed image type from the declared type, else from the extension; null when not an image. */
export function guessImageContentType(
  contentType: string | null | undefined,
  filename?: string
): string | null {
  const declared = (contentType || "").split(";")[0]!.trim().toLowerCase()
  if (declared && ALLOWED_TYPES.has(declared)) return declared
  const dot = (filename || "").lastIndexOf(".")
  if (dot < 0) return null
  return EXTENSION_TYPES[(filename || "").slice(dot + 1).toLowerCase()] ?? null
}

/**
 * CLI / PicGo may percent-encode X-File-Name (Node fetch ByteString); decode only when the
 * round trip is exact, so raw UTF-8 names (curl) stay as they are (legacy rule).
 */
export function sanitizeImageName(raw: string): string {
  let decoded = raw
  try {
    const once = decodeURIComponent(raw)
    if (encodeURIComponent(once) === raw) decoded = once
  } catch {
    decoded = raw
  }
  const cleaned = decoded.replace(/\\/g, "/").split("/").pop() || ""
  return (
    cleaned
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f]/g, "")
      .trim()
      .slice(0, 200)
  )
}

export function sitesHostOf(env: Pick<Env, "SITES_HOST">): string | null {
  return normalizeSitesHost(env.SITES_HOST) || null
}

export function publicImageUrl(
  sitesHost: string | null,
  id: string
): string | null {
  return sitesHost ? `https://${sitesHost}/i/${id}` : null
}

export function imageMarkdown(url: string | null): string {
  return url ? `![](${url})` : ""
}

export function toHostedImage(
  object: R2Object,
  sitesHost: string | null
): HostedImage | null {
  const id = object.key.slice(R2_KEYS.images.length)
  if (!isImageId(id)) return null
  const name =
    object.customMetadata?.name ||
    object.httpMetadata?.contentDisposition?.match(/filename="([^"]+)"/)?.[1] ||
    id
  const contentType =
    object.customMetadata?.contentType ||
    object.httpMetadata?.contentType ||
    "application/octet-stream"
  const uploaded =
    object.uploaded instanceof Date && !Number.isNaN(object.uploaded.getTime())
      ? object.uploaded.toISOString()
      : new Date(0).toISOString()
  const url = publicImageUrl(sitesHost, id)
  return {
    id,
    name,
    size: Number(object.size) || 0,
    uploaded,
    contentType,
    url,
    markdown: imageMarkdown(url),
  }
}

export async function listImages(
  bucket: R2Bucket,
  sitesHost: string | null
): Promise<HostedImage[]> {
  const images: HostedImage[] = []
  let cursor: string | undefined
  do {
    const listing = await bucket.list({
      prefix: R2_KEYS.images,
      cursor,
      include: ["httpMetadata", "customMetadata"],
    })
    for (const object of listing.objects) {
      const image = toHostedImage(object, sitesHost)
      if (image) images.push(image)
    }
    cursor = listing.truncated ? listing.cursor : undefined
  } while (cursor)
  images.sort((a, b) => b.uploaded.localeCompare(a.uploaded))
  return images
}

/** Validate and store one image (legacy messages). */
export async function storeImage(
  bucket: R2Bucket,
  input: { bytes: ArrayBuffer; filename: string; declaredType: string },
  sitesHost: string | null
): Promise<HostedImage> {
  if (input.bytes.byteLength === 0)
    throw new HttpError(400, "empty_file", "空文件")
  if (input.bytes.byteLength > IMAGE_MAX_BYTES)
    throw new HttpError(413, "payload_too_large", "图片超过 20MB 上限")
  const contentType = guessImageContentType(input.declaredType, input.filename)
  if (!contentType) throw new HttpError(400, "not_an_image", "仅支持图片文件")
  const id = createImageId()
  const name = input.filename || `image-${id}`
  await bucket.put(imageObjectKey(id), input.bytes, {
    httpMetadata: { contentType },
    customMetadata: { name, contentType },
  })
  const url = publicImageUrl(sitesHost, id)
  return {
    id,
    name,
    size: input.bytes.byteLength,
    uploaded: new Date().toISOString(),
    contentType,
    url,
    markdown: imageMarkdown(url),
  }
}

/** Delete an image and drop this colo's edge copy. Returns false when it did not exist. */
export async function deleteImage(env: Env, id: string): Promise<boolean> {
  const key = imageObjectKey(id)
  if ((await env.BUCKET.head(key)) === null) return false
  await env.BUCKET.delete(key)
  const host = sitesHostOf(env)
  if (host) {
    try {
      await caches.default.delete(edgeCacheKey(host, id))
    } catch {
      // the edge copy expires on its own (s-maxage)
    }
  }
  return true
}

/* ------------------------------------------------------------------------------------------ */
/* Serving                                                                                     */

/** Browsers may keep an image for a year (ids never change content); edges re-check daily. */
const PUBLIC_CACHE_CONTROL =
  "public, max-age=31536000, s-maxage=86400, immutable"
const PRIVATE_CACHE_CONTROL = "private, max-age=31536000, immutable"

function safeFilename(name: string): string {
  const cleaned = name.replace(/\\/g, "/").split("/").pop() || "image"
  return cleaned.replace(/[^\w.\-()+ ]+/g, "_").slice(0, 128) || "image"
}

/** SVG never opens as a navigable document: attachment + nosniff (+ sandbox). */
export function imageResponseHeaders(options: {
  contentType: string
  filename?: string
  etag?: string
  cacheControl?: string
}): Headers {
  const headers = new Headers()
  const svg = isSvg(options.contentType, options.filename)
  headers.set(
    "Content-Type",
    svg ? "image/svg+xml" : options.contentType || "application/octet-stream"
  )
  headers.set("X-Content-Type-Options", "nosniff")
  headers.set("X-Robots-Tag", "noindex")
  headers.set("Cache-Control", options.cacheControl ?? PUBLIC_CACHE_CONTROL)
  if (svg) {
    headers.set(
      "Content-Disposition",
      `attachment; filename="${safeFilename(options.filename || "image.svg")}"`
    )
    headers.set("Content-Security-Policy", "sandbox")
  } else {
    headers.set("Content-Disposition", "inline")
  }
  if (options.etag) headers.set("ETag", options.etag)
  return headers
}

function edgeCacheKey(host: string, id: string): Request {
  return new Request(`https://${host}/i/${id}`, { method: "GET" })
}

function notModified(
  request: Request,
  etag: string | null,
  headers: Headers
): Response | null {
  const match = request.headers.get("If-None-Match")
  if (!match || !etag) return null
  const tags = match.split(",").map((tag) => tag.trim())
  if (!tags.includes(etag) && !tags.includes("*")) return null
  return new Response(null, { status: 304, headers })
}

async function readImage(env: Env, id: string): Promise<R2ObjectBody | null> {
  return env.BUCKET.get(imageObjectKey(id))
}

function headersFor(object: R2Object, cacheControl: string): Headers {
  const contentType =
    object.customMetadata?.contentType ||
    object.httpMetadata?.contentType ||
    "application/octet-stream"
  return imageResponseHeaders({
    contentType,
    filename: object.customMetadata?.name,
    etag: object.httpEtag,
    cacheControl,
  })
}

/**
 * `GET|HEAD https://<SITES_HOST>/i/{id}` (public). 404 while the `imageHost` flag is off or the id
 * is unknown; responses are cached at the edge (pass `ctx` so the cache write never delays them).
 */
export async function serveImageHost(
  request: Request,
  env: Env,
  id: string,
  ctx?: ExecutionContext
): Promise<Response> {
  const flags = await loadFeatureFlags(env.BUCKET)
  if (!flags.imageHost || !isImageId(id)) return featureDisabled()
  const head = request.method.toUpperCase() === "HEAD"
  const host = sitesHostOf(env) ?? new URL(request.url).hostname
  const cacheKey = edgeCacheKey(host, id)

  const cached = await caches.default.match(cacheKey)
  if (cached) {
    const etag = cached.headers.get("ETag")
    return (
      notModified(request, etag, cached.headers) ??
      (head ? new Response(null, cached) : cached)
    )
  }

  const object = await readImage(env, id)
  if (!object) return featureDisabled()
  const headers = headersFor(object, PUBLIC_CACHE_CONTROL)
  const conditional = notModified(request, object.httpEtag, headers)
  if (conditional || head) {
    await object.body.cancel()
    return conditional ?? new Response(null, { headers })
  }
  const response = new Response(object.body, { headers })
  const write = caches.default
    .put(cacheKey, response.clone())
    .catch(() => undefined)
  if (ctx) ctx.waitUntil(write)
  else await write
  return response
}

/** `GET /api/images/{id}/raw` for the owner's gallery (no SITES_HOST needed); browser-cached only. */
export async function serveImageForOwner(
  request: Request,
  env: Env,
  id: string
): Promise<Response> {
  const object = await readImage(env, id)
  if (!object) throw new HttpError(404, "not_found", "Not Found")
  const headers = headersFor(object, PRIVATE_CACHE_CONTROL)
  const conditional = notModified(request, object.httpEtag, headers)
  if (conditional) {
    await object.body.cancel()
    return conditional
  }
  return new Response(object.body, { headers })
}
