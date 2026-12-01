/**
 * POST: the legacy multipart extension used by the old web client and scripts.
 *   POST ?uploads     → 200 { key, uploadId }
 *   POST ?uploadId=…  → 200 with `etag`, body { parts: [{ partNumber, etag }] }
 * (parts go through `PUT ?uploadId&partNumber`, see put.ts). Anything else is 405.
 */
import { isValidThumbnailDigest } from "../../core/storage"
import { readJson, isRecord } from "../../core/validate"
import { completeMultipart, createMultipart } from "../../services/uploads"
import { davError, methodNotAllowed, type DavContext } from "../context"
import { assertCanWrite } from "../locks"
import { requestMtime, uploadContentType } from "./shared"

function isUploadedPart(value: unknown): value is R2UploadedPart {
  return (
    isRecord(value) &&
    Number.isSafeInteger(value.partNumber) &&
    typeof value.etag === "string"
  )
}

async function createUpload(ctx: DavContext): Promise<Response> {
  const { request, key, storage, env } = ctx
  if (key === "" || ctx.trailingSlash) throw davError(400, "Bad Request")
  await assertCanWrite(ctx, key)
  const raw = request.headers.get("fd-thumbnail")
  const thumbnail = isValidThumbnailDigest(raw) ? raw : undefined
  // Ref first: a concurrent delete of the last file sharing this thumbnail cannot collect it while parts upload.
  if (thumbnail) await storage.addThumbnailRef(thumbnail, key)
  const upload = await createMultipart(env, {
    key,
    contentType: uploadContentType(request, key),
    mtime: requestMtime(request).mtime,
    thumbnail,
  })
  return new Response(JSON.stringify(upload), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  })
}

async function completeUpload(
  ctx: DavContext,
  uploadId: string
): Promise<Response> {
  let body: unknown
  try {
    body = await readJson(ctx.request)
  } catch {
    throw davError(400, "Bad Request")
  }
  if (
    !isRecord(body) ||
    !Array.isArray(body.parts) ||
    !body.parts.every(isUploadedPart)
  ) {
    throw davError(400, "Bad Request")
  }
  try {
    const object = await completeMultipart(ctx.env, {
      key: ctx.key,
      uploadId,
      parts: body.parts,
    })
    return new Response(null, {
      status: 200,
      headers: { etag: object.httpEtag },
    })
  } catch (error) {
    // Legacy: every completion failure (unknown upload, bad part etags) is a 400 with the reason.
    throw davError(400, error instanceof Error ? error.message : "Bad Request")
  }
}

export async function handlePost(ctx: DavContext): Promise<Response> {
  const params = ctx.url.searchParams
  if (params.has("uploads")) return createUpload(ctx)
  const uploadId = params.get("uploadId")
  if (uploadId) return completeUpload(ctx, uploadId)
  throw methodNotAllowed()
}
