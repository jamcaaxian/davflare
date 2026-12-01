/**
 * PUT: stream a file into R2 through the uploads service, plus the multipart part upload of the
 * legacy `?uploadId&partNumber` extension.
 *
 * Overwrites keep dead properties and active locks (Finder's LOCK → PUT → UNLOCK) but not the old
 * logical mtime: new content takes the client's `X-OC-Mtime` / `X-File-Mtime` or the upload time.
 * A v1 `fd-thumbnail` digest registers its ref before the write (a concurrent GC can never collect
 * a thumbnail a new file is about to use) and must already exist, else 409 so the client retries.
 */
import { META } from "@shared/constants"
import {
  isValidThumbnailDigest,
  thumbnailObjectKey,
  thumbnailRefKey,
} from "../../core/storage"
import { putFile, uploadPart } from "../../services/uploads"
import {
  createdResponse,
  davError,
  PUT_MAX_BYTES,
  type DavContext,
} from "../context"
import { assertCanWrite, preservedMetadata } from "../locks"
import {
  assertParentCollection,
  declaredLength,
  isCollectionObject,
  isV1ThumbnailKey,
  requestMtime,
  uploadContentType,
} from "./shared"

const TOO_LARGE_MESSAGE =
  "单个文件需小于 100MB（Cloudflare 单次请求体上限），无法通过 WebDAV 直传。请改用网页端上传（支持大文件分块与断点续传）。"

const PRECONDITION_HEADERS = [
  "If-Match",
  "If-None-Match",
  "If-Modified-Since",
  "If-Unmodified-Since",
] as const

function preconditions(request: Request): Headers | undefined {
  const headers = new Headers()
  for (const name of PRECONDITION_HEADERS) {
    const value = request.headers.get(name)
    if (value !== null) headers.set(name, value)
  }
  return [...PRECONDITION_HEADERS].some((name) => headers.has(name))
    ? headers
    : undefined
}

function etagHeaders(
  object: R2Object,
  extra: Record<string, string> = {}
): Headers {
  const headers = new Headers(extra)
  const etag = object.httpEtag || (object.etag ? `"${object.etag}"` : "")
  if (etag) headers.set("ETag", etag)
  return headers
}

async function handleUploadPart(ctx: DavContext): Promise<Response> {
  const { request, url, key, env } = ctx
  const uploadId = url.searchParams.get("uploadId")
  const partNumberRaw = url.searchParams.get("partNumber") ?? ""
  if (!uploadId || !/^\d+$/.test(partNumberRaw) || request.body === null)
    throw davError(400, "Bad Request")
  const partNumber = Number(partNumberRaw)
  if (
    !Number.isSafeInteger(partNumber) ||
    partNumber < 1 ||
    partNumber > 10_000
  )
    throw davError(400, "Bad Request")
  const part = await uploadPart(env, {
    key,
    uploadId,
    partNumber,
    body: request.body,
    size: declaredLength(request),
  })
  return new Response(null, {
    status: 200,
    headers: { "Content-Type": "application/json", etag: part.etag },
  })
}

export async function handlePut(ctx: DavContext): Promise<Response> {
  const { request, url, key, storage, env } = ctx
  if (url.searchParams.has("uploadId") && url.searchParams.has("partNumber"))
    return handleUploadPart(ctx)

  const length = declaredLength(request)
  if (length !== undefined && length >= PUT_MAX_BYTES) {
    return new Response(TOO_LARGE_MESSAGE, {
      status: 413,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    })
  }
  if (key === "" || ctx.trailingSlash) throw davError(405, "Method Not Allowed")

  const body = request.body ?? new Uint8Array()

  // v1 thumbnail objects (legacy web client): content-addressed, outside the user tree.
  if (isV1ThumbnailKey(key)) {
    const existing = await storage.head(key)
    const object = await putFile(env, {
      key,
      body,
      size: length,
      contentType: request.headers.get("Content-Type") || "image/png",
      ensureParents: false,
    })
    return existing
      ? new Response(null, { status: 204, headers: etagHeaders(object) })
      : createdResponse(key, false, etagHeaders(object))
  }

  const lockState = await assertCanWrite(ctx, key)
  const existing = lockState.object
  if (
    isCollectionObject(existing) ||
    (existing === null && (await storage.hasChildren(key)))
  ) {
    throw davError(405, "Method Not Allowed")
  }
  await assertParentCollection(storage, key)

  const customMetadata = preservedMetadata(existing?.customMetadata)
  delete customMetadata[META.mtime]
  const previousThumbnail = existing?.customMetadata?.[META.thumbnail]
  const rawThumbnail = request.headers.get("fd-thumbnail")
  const thumbnail = isValidThumbnailDigest(rawThumbnail)
    ? rawThumbnail
    : undefined
  const dropNewRef = async () => {
    if (thumbnail && thumbnail !== previousThumbnail)
      await env.BUCKET.delete(thumbnailRefKey(thumbnail, key))
  }
  if (thumbnail) {
    await storage.addThumbnailRef(thumbnail, key)
    if ((await storage.head(thumbnailObjectKey(thumbnail))) === null) {
      await dropNewRef()
      throw davError(409, "Thumbnail is missing")
    }
  }

  const { mtime, accepted } = requestMtime(request)
  let object: R2Object
  try {
    object = await putFile(env, {
      key,
      body,
      size: length,
      contentType: uploadContentType(request, key),
      mtime,
      thumbnail,
      customMetadata,
      onlyIf: preconditions(request),
      ensureParents: false,
    })
  } catch (error) {
    await dropNewRef()
    throw error
  }

  if (thumbnail && existing && previousThumbnail !== thumbnail)
    await storage.releaseThumbnailRefs([existing])

  const headers = etagHeaders(
    object,
    accepted ? { "X-OC-MTime": "accepted" } : {}
  )
  return existing
    ? new Response(null, { status: 204, headers })
    : createdResponse(key, false, headers)
}
