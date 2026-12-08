/**
 * `/api/upload` (legacy contract: shared/api/uploads.ts, legacy/functions/api/upload.ts) on top of
 * the one upload implementation in worker/services/uploads (shared with WebDAV and MCP).
 *
 *   POST   ?path=<folder>/[&overwrite=1]                multipart field `file`, or raw body + X-File-Name
 *   POST   ?uploads&path=<file key>                     create a multipart upload
 *   PUT    ?path=<file key>&uploadId=&partNumber=       one part (raw body)
 *   POST   ?path=<file key>&uploadId=  {parts}          complete
 *   DELETE ?path=<file key>&uploadId=                   abort (idempotent)
 *
 * v2: bodies stream into R2 (legacy buffered them), `X-File-Mtime` sets the logical mtime, a raw
 * body without Content-Length is accepted (chunked into R2 multipart), and multipart creation onto
 * an existing folder is a 409.
 */
import type {
  MultipartCompleteResponse,
  MultipartCreateResponse,
  MultipartPart,
  MultipartPartResponse,
  UploadResponse,
} from "@shared/api/uploads"
import {
  MTIME_HEADER,
  MULTIPART_MAX_PARTS,
  SINGLE_UPLOAD_MAX_BYTES,
} from "@shared/constants"
import { normalizeFolderPrefix, normalizeKey } from "@shared/paths"
import {
  assertWithinRoot,
  requireScope,
  requireWritable,
  type Principal,
} from "../core/auth"
import {
  badRequest,
  conflict,
  expectKey,
  HttpError,
  isClientAbort,
  json,
  noContent,
} from "../core/http"
import { parseMtime, Storage } from "../core/storage"
import { isRecord, isTruthyParam, readJson } from "../core/validate"
import type { Env } from "../env"
import { createRouter } from "../hono"
import { sanitizeUploadName } from "../services/files"
import {
  abortMultipart,
  completeMultipart,
  createMultipart,
  uploadPart,
  uploadToFolder,
} from "../services/uploads"

export const uploadRoutes = createRouter()

const TOO_LARGE =
  "单次上传超过 Cloudflare Workers 约 100MB 的请求限制。更大的文件请改用网页端分块上传。"
const MULTIPART_PATH = {
  missing: "分块上传需要 path 指向完整文件键",
  internal: "禁止写入内部目录",
} as const

function tooLarge(): HttpError {
  return new HttpError(413, "payload_too_large", TOO_LARGE)
}

/** Declared body length, when the client sent a valid Content-Length. */
function declaredLength(request: Request): number | undefined {
  const raw = request.headers.get("Content-Length")
  if (raw === null || !/^\d+$/.test(raw.trim())) return undefined
  const value = Number(raw.trim())
  return Number.isSafeInteger(value) ? value : undefined
}

/** Resolve the principal for a write to `key` (owner, or a writable `api` token inside its root). */
function writer(principal: Principal, key: string): void {
  requireScope(principal, "api")
  requireWritable(principal)
  assertWithinRoot(principal, key)
}

/** A stream that is known to carry at least one byte (an empty raw upload is a 400, like before). */
async function nonEmpty(
  stream: ReadableStream<Uint8Array>
): Promise<ReadableStream<Uint8Array>> {
  const reader = stream.getReader()
  let first: Uint8Array | undefined
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    if (value && value.byteLength > 0) {
      first = value
      break
    }
  }
  if (!first) {
    reader.releaseLock()
    throw badRequest("文件内容为空")
  }
  const head = first
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(head)
    },
    async pull(controller) {
      const { value, done } = await reader.read()
      if (done) controller.close()
      else controller.enqueue(value)
    },
    cancel(reason) {
      return reader.cancel(reason)
    },
  })
}

interface IncomingFile {
  name: string
  body: ReadableStream<Uint8Array>
  size: number | undefined
  contentType: string
}

async function readIncomingFile(request: Request): Promise<IncomingFile> {
  const declared = declaredLength(request)
  if (declared !== undefined && declared >= SINGLE_UPLOAD_MAX_BYTES)
    throw tooLarge()
  const contentType = request.headers.get("Content-Type") ?? ""

  if (contentType.toLowerCase().includes("multipart/form-data")) {
    let form: FormData
    try {
      form = await request.formData()
    } catch {
      throw badRequest("无法解析上传内容")
    }
    const file = form.get("file")
    if (!(file instanceof File))
      throw badRequest("请使用 multipart 字段 file 上传文件")
    if (file.size >= SINGLE_UPLOAD_MAX_BYTES) throw tooLarge()
    const name = sanitizeUploadName(file.name)
    if (!name) throw badRequest("文件名无效")
    return {
      name,
      body: file.stream(),
      size: file.size,
      contentType: file.type || "application/octet-stream",
    }
  }

  const name = sanitizeUploadName(request.headers.get("X-File-Name") ?? "")
  if (!name) throw badRequest("原始请求体上传需要提供 X-File-Name 头")
  if (declared === 0 || !request.body) throw badRequest("文件内容为空")
  return {
    name,
    body: declared === undefined ? await nonEmpty(request.body) : request.body,
    size: declared,
    contentType: contentType || "application/octet-stream",
  }
}

async function singleUpload(
  env: Env,
  principal: Principal,
  request: Request,
  url: URL
): Promise<Response> {
  const folder = expectKey(
    normalizeFolderPrefix(url.searchParams.get("path")),
    { internal: "禁止写入内部目录" }
  )
  // The name is a single segment, so the target stays inside the folder (and a token's root).
  writer(principal, folder.replace(/\/$/, ""))
  const incoming = await readIncomingFile(request)
  const body: UploadResponse = await uploadToFolder(env, {
    folder,
    name: incoming.name,
    body: incoming.body,
    size: incoming.size,
    contentType: incoming.contentType,
    overwrite: isTruthyParam(url.searchParams.get("overwrite")),
    mtime: parseMtime(request.headers.get(MTIME_HEADER)),
  })
  return json(body, 201)
}

function multipartKey(url: URL): string {
  return expectKey(normalizeKey(url.searchParams.get("path")), MULTIPART_PATH)
}

/** Legacy answered every multipart failure (unknown upload, bad parts…) with a 400 + message. */
function multipartFailure(error: unknown, fallback: string): HttpError {
  if (error instanceof HttpError) {
    return error.status === 404
      ? new HttpError(400, error.code, error.message)
      : error
  }
  return badRequest(
    error instanceof Error && error.message ? error.message : fallback
  )
}

function parsePartNumber(raw: string | null): number {
  if (!raw || !/^\d+$/.test(raw)) throw badRequest("partNumber 不合法")
  const value = Number(raw)
  if (value < 1 || value > MULTIPART_MAX_PARTS)
    throw badRequest(`partNumber 需在 1-${MULTIPART_MAX_PARTS}`)
  return value
}

/** Ascending, unique, in range, each with an etag — what R2 needs (legacy validation). */
function parseParts(body: unknown): MultipartPart[] {
  if (!isRecord(body) || !Array.isArray(body.parts))
    throw badRequest("parts 参数不合法")
  const parts = body.parts.map((part: unknown) => ({
    partNumber: Number(isRecord(part) ? part.partNumber : Number.NaN),
    etag:
      isRecord(part) && part.etag !== undefined && part.etag !== null
        ? String(part.etag)
        : "",
  }))
  const valid =
    parts.length > 0 &&
    parts.length <= MULTIPART_MAX_PARTS &&
    parts.every(
      (part, index) =>
        Number.isInteger(part.partNumber) &&
        part.partNumber >= 1 &&
        part.partNumber <= MULTIPART_MAX_PARTS &&
        part.etag !== "" &&
        (index === 0 || part.partNumber > parts[index - 1]!.partNumber)
    )
  if (!valid) throw badRequest("parts 参数不合法")
  return parts
}

uploadRoutes.post("/", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  requireWritable(principal)
  const request = c.req.raw
  const url = new URL(request.url)

  // ① create
  if (url.searchParams.has("uploads")) {
    const key = multipartKey(url)
    writer(principal, key)
    if ((await new Storage(c.env.BUCKET).stat(key))?.kind === "dir")
      throw conflict("目标已存在且为目录，无法覆盖")
    const created = await createMultipart(c.env, {
      key,
      contentType: request.headers.get("Content-Type") || undefined,
      mtime: parseMtime(request.headers.get(MTIME_HEADER)),
    })
    const body: MultipartCreateResponse = {
      key: created.key,
      uploadId: created.uploadId,
    }
    return json(body, 201)
  }

  // ③ complete
  const uploadId = url.searchParams.get("uploadId")
  if (uploadId) {
    const key = multipartKey(url)
    writer(principal, key)
    let raw: unknown
    try {
      raw = await readJson(request)
    } catch (error) {
      if (error instanceof HttpError && error.status === 413) throw error
      throw badRequest("无法解析 JSON")
    }
    const parts = parseParts(raw)
    let object: R2Object
    try {
      object = await completeMultipart(c.env, { key, uploadId, parts })
    } catch (error) {
      throw multipartFailure(error, "完成分块上传失败")
    }
    const body: MultipartCompleteResponse = {
      key: object.key,
      size: object.size,
      etag: object.httpEtag ?? "",
    }
    return json(body)
  }

  return singleUpload(c.env, principal, request, url)
})

// ② one part
uploadRoutes.put("/", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  requireWritable(principal)
  const request = c.req.raw
  const url = new URL(request.url)
  const key = multipartKey(url)
  writer(principal, key)
  const uploadId = url.searchParams.get("uploadId")
  if (!uploadId) throw badRequest("缺少 uploadId")
  const partNumber = parsePartNumber(url.searchParams.get("partNumber"))
  if (!request.body) throw badRequest("缺少分块内容")
  let part: R2UploadedPart
  try {
    part = await uploadPart(c.env, {
      key,
      uploadId,
      partNumber,
      body: request.body,
      size: declaredLength(request),
    })
  } catch (error) {
    // A dropped connection is the client's abort, not a bad part (see renderError).
    if (isClientAbort(request, error)) throw error
    throw multipartFailure(error, "上传分块失败")
  }
  const body: MultipartPartResponse = {
    partNumber: part.partNumber,
    etag: part.etag,
  }
  return json(body)
})

// ④ abort — unknown or finished uploads are treated as already gone
uploadRoutes.delete("/", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  requireWritable(principal)
  const url = new URL(c.req.url)
  const key = multipartKey(url)
  writer(principal, key)
  const uploadId = url.searchParams.get("uploadId")
  if (!uploadId) throw badRequest("缺少 uploadId")
  try {
    await abortMultipart(c.env, { key, uploadId })
  } catch {
    // idempotent
  }
  return noContent()
})
