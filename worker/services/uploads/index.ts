/**
 * Uploads service — the ONE implementation of single-request and multipart uploads, shared by
 * `/api/upload` (files slice), WebDAV PUT and the WebDAV `?uploads` extension (webdav slice),
 * collect uploads (sharing slice) and MCP.
 *
 * Rules: bodies are streamed into R2 (never buffered whole); `mtime` becomes
 * `customMetadata.mtime`; `thumbnail` (a v1 digest) becomes `customMetadata.thumbnail` and registers
 * a ref marker; parents are ensured unless `ensureParents: false`.
 */
import type { UploadResponse } from "@shared/api/uploads"
import { META, MULTIPART_MIN_PART_BYTES } from "@shared/constants"
import { HttpError } from "../../core/http"
import { isValidThumbnailDigest, Storage } from "../../core/storage"
import type { Env } from "../../env"
import { resolveUploadTarget } from "../files"

export type UploadBody =
  ReadableStream<Uint8Array> | ArrayBuffer | ArrayBufferView | string | Blob

export interface PutFileInput {
  key: string
  body: UploadBody
  /** Byte length; lets a stream go straight to R2. Unknown-length streams are chunked (see below). */
  size?: number
  contentType?: string
  /** Logical modification time (ms epoch). */
  mtime?: number
  /** v1 thumbnail digest to attach. */
  thumbnail?: string
  /**
   * Extra customMetadata to store with the object (WebDAV keeps dead properties and active locks
   * across an overwrite). `mtime` and `thumbnail` above take precedence over the same keys here.
   */
  customMetadata?: Record<string, string>
  onlyIf?: R2Conditional | Headers
  /** Default true. */
  ensureParents?: boolean
}

/** Part size used when a stream of unknown length has to be split (R2 needs equal-sized parts). */
const STREAM_PART_BYTES = Math.max(MULTIPART_MIN_PART_BYTES, 8 * 1024 * 1024)

function objectMetadata(input: {
  customMetadata?: Record<string, string>
  mtime?: number
  thumbnail?: string
}): Record<string, string> {
  const customMetadata: Record<string, string> = { ...input.customMetadata }
  if (input.mtime !== undefined)
    customMetadata[META.mtime] = String(Math.trunc(input.mtime))
  if (isValidThumbnailDigest(input.thumbnail))
    customMetadata[META.thumbnail] = input.thumbnail
  return customMetadata
}

/** R2 needs the length of a streamed body; FixedLengthStream supplies it and enforces it. */
function withKnownLength(
  body: UploadBody,
  size: number | undefined
): Exclude<UploadBody, ReadableStream<Uint8Array>> | ReadableStream {
  if (!(body instanceof ReadableStream)) return body
  if (size === undefined)
    throw new Error("withKnownLength: size required for streams")
  const fixed = new FixedLengthStream(size)
  // A short or long body errors the readable side, which makes the R2 put reject.
  body.pipeTo(fixed.writable).catch(() => undefined)
  return fixed.readable
}

function mapR2Error(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error)
  if (/does not exist|NoSuchUpload|10024/i.test(message)) {
    throw new HttpError(404, "upload_not_found", "Upload not found", {
      cause: error,
    })
  }
  if (/part|too small|EntityTooSmall|InvalidPart/i.test(message)) {
    throw new HttpError(400, "invalid_parts", message, { cause: error })
  }
  throw error
}

/**
 * Write one file. Throws HttpError 412 `precondition_failed` when `onlyIf` does not hold.
 */
export async function putFile(
  env: Env,
  input: PutFileInput
): Promise<R2Object> {
  const storage = new Storage(env.BUCKET)
  if (input.ensureParents !== false) await storage.ensureParents(input.key)

  if (input.body instanceof ReadableStream && input.size === undefined) {
    return putUnknownLengthStream(env, input.key, input.body, input)
  }

  const result = await storage.putFile(
    input.key,
    withKnownLength(input.body, input.size),
    {
      contentType: input.contentType,
      customMetadata: objectMetadata({
        customMetadata: input.customMetadata,
        thumbnail: input.thumbnail,
      }),
      mtime: input.mtime,
      onlyIf: input.onlyIf,
    }
  )
  if (!result)
    throw new HttpError(412, "precondition_failed", "Precondition Failed")
  return result
}

export interface FolderUploadInput {
  /** Listing prefix: `""` (root) or `"a/b/"`. */
  folder: string
  /** A sanitised file name (one path segment). */
  name: string
  body: UploadBody
  size?: number
  contentType: string
  /** Keep the name and replace an existing file; otherwise a taken name becomes `name (2).ext`. */
  overwrite: boolean
  mtime?: number
}

/** `POST /api/upload?path=<folder>/` (and MCP `upload` up to 1 MiB): name the target, then write it. */
export async function uploadToFolder(
  env: Env,
  input: FolderUploadInput
): Promise<UploadResponse> {
  const target = await resolveUploadTarget(
    env,
    input.folder,
    input.name,
    input.overwrite
  )
  const object = await putFile(env, {
    key: target.key,
    body: input.body,
    size: input.size,
    contentType: input.contentType,
    mtime: input.mtime,
  })
  return {
    key: target.key,
    name: target.name,
    size: object.size,
    path: input.folder || "/",
    overwritten: target.overwritten,
  }
}

/**
 * A stream without a declared length (e.g. chunked PUT with no X-Expected-Entity-Length) is cut into
 * equal parts and written as a multipart upload, so memory stays bounded by one part. Small bodies
 * end up as a single put. Preconditions are checked up front (best effort; R2 multipart has none).
 */
async function putUnknownLengthStream(
  env: Env,
  key: string,
  stream: ReadableStream<Uint8Array>,
  input: PutFileInput
): Promise<R2Object> {
  if (input.onlyIf) {
    // get() with onlyIf returns the object without a body when the precondition fails.
    const probe = await env.BUCKET.get(key, { onlyIf: input.onlyIf })
    if (probe && "body" in probe) await probe.body.cancel()
    else if (probe)
      throw new HttpError(412, "precondition_failed", "Precondition Failed")
  }
  const httpMetadata = {
    contentType: input.contentType || "application/octet-stream",
  }
  const customMetadata = objectMetadata(input)
  const reader = stream.getReader()
  const pending: Uint8Array[] = []
  let pendingBytes = 0
  let upload: R2MultipartUpload | null = null
  const parts: R2UploadedPart[] = []

  const takeBytes = (count: number): Uint8Array => {
    const out = new Uint8Array(count)
    let offset = 0
    while (offset < count) {
      const head = pending[0]
      const need = count - offset
      if (head.byteLength <= need) {
        out.set(head, offset)
        offset += head.byteLength
        pending.shift()
      } else {
        out.set(head.subarray(0, need), offset)
        pending[0] = head.subarray(need)
        offset += need
      }
    }
    pendingBytes -= count
    return out
  }

  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (value && value.byteLength > 0) {
        pending.push(value)
        pendingBytes += value.byteLength
      }
      while (
        pendingBytes >= STREAM_PART_BYTES &&
        (!done || pendingBytes > STREAM_PART_BYTES)
      ) {
        upload ??= await env.BUCKET.createMultipartUpload(key, {
          httpMetadata,
          customMetadata,
        })
        parts.push(
          await upload.uploadPart(
            parts.length + 1,
            takeBytes(STREAM_PART_BYTES)
          )
        )
      }
      if (done) break
    }
    const rest = takeBytes(pendingBytes)
    if (!upload) {
      const object = await env.BUCKET.put(key, rest, {
        httpMetadata,
        customMetadata,
        onlyIf: input.onlyIf,
      })
      if (!object)
        throw new HttpError(412, "precondition_failed", "Precondition Failed")
      await new Storage(env.BUCKET).addThumbnailRef(
        customMetadata[META.thumbnail],
        key
      )
      return object
    }
    if (rest.byteLength > 0)
      parts.push(await upload.uploadPart(parts.length + 1, rest))
    const object = await upload.complete(parts)
    await new Storage(env.BUCKET).addThumbnailRef(
      customMetadata[META.thumbnail],
      key
    )
    return object
  } catch (error) {
    if (upload) await upload.abort().catch(() => undefined)
    throw error
  } finally {
    reader.releaseLock()
  }
}

export interface CreateMultipartInput {
  key: string
  contentType?: string
  mtime?: number
  thumbnail?: string
  /** Extra customMetadata (see PutFileInput.customMetadata). */
  customMetadata?: Record<string, string>
  /** Default true. */
  ensureParents?: boolean
}

export async function createMultipart(
  env: Env,
  input: CreateMultipartInput
): Promise<{ key: string; uploadId: string }> {
  if (input.ensureParents !== false)
    await new Storage(env.BUCKET).ensureParents(input.key)
  const upload = await env.BUCKET.createMultipartUpload(input.key, {
    httpMetadata: {
      contentType: input.contentType || "application/octet-stream",
    },
    customMetadata: objectMetadata(input),
  })
  return { key: upload.key, uploadId: upload.uploadId }
}

export interface UploadPartInput {
  key: string
  uploadId: string
  partNumber: number
  body: UploadBody
  size?: number
}

export async function uploadPart(
  env: Env,
  input: UploadPartInput
): Promise<R2UploadedPart> {
  const upload = env.BUCKET.resumeMultipartUpload(input.key, input.uploadId)
  let body = input.body
  if (body instanceof ReadableStream && input.size === undefined) {
    // Parts are bounded by the request size limit, so buffering one is safe.
    body = await new Response(body).arrayBuffer()
  }
  try {
    return await upload.uploadPart(
      input.partNumber,
      withKnownLength(body, input.size)
    )
  } catch (error) {
    mapR2Error(error)
  }
}

export async function completeMultipart(
  env: Env,
  input: { key: string; uploadId: string; parts: R2UploadedPart[] }
): Promise<R2Object> {
  const upload = env.BUCKET.resumeMultipartUpload(input.key, input.uploadId)
  let object: R2Object
  try {
    object = await upload.complete(
      [...input.parts].sort((a, b) => a.partNumber - b.partNumber)
    )
  } catch (error) {
    mapR2Error(error)
  }
  await new Storage(env.BUCKET).addThumbnailRef(
    object.customMetadata?.[META.thumbnail],
    input.key
  )
  return object
}

export async function abortMultipart(
  env: Env,
  input: { key: string; uploadId: string }
): Promise<void> {
  try {
    await env.BUCKET.resumeMultipartUpload(input.key, input.uploadId).abort()
  } catch (error) {
    mapR2Error(error)
  }
}
