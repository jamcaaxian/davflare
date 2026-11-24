/**
 * Byte-carrying tools: upload (inline ≤ 1 MiB, multipart above, 25 MB cap), download (inline
 * ≤ 1 MiB, `part`/`partSize` pages as base64), zip (archive with a known size; inline or paged).
 * Legacy contract: legacy/functions/_mcp.ts + _mcpTransfer.ts (messages and JSON shapes).
 */
import type {
  McpDownloadInline,
  McpDownloadPart,
  McpZipInline,
  McpZipPart,
} from "@shared/api/mcp"
import {
  MCP_DOWNLOAD_PART_SIZE,
  MCP_MAX_BYTES,
  MCP_MAX_UPLOAD_BYTES,
  MCP_UPLOAD_PART_SIZE,
} from "@shared/api/mcp"
import type { MultipartCompleteResponse } from "@shared/api/uploads"
import {
  isInternalKey,
  normalizeFileKey,
  normalizeFolderPrefix,
  normalizeKey,
} from "@shared/paths"
import { contentTypeFromName, withUtf8Charset } from "../../core/contentType"
import { badRequest, conflict, expectKey, notFound } from "../../core/http"
import { Storage } from "../../core/storage"
import type { Env } from "../../env"
import { archiveKey } from "../../services/archive"
import {
  DIRECTORY_DOWNLOAD,
  openFile,
  sanitizeUploadName,
} from "../../services/files"
import {
  abortMultipart,
  completeMultipart,
  createMultipart,
  uploadPart,
  uploadToFolder,
} from "../../services/uploads"
import {
  decodeContent,
  encodeBase64,
  isUtf8Text,
  readStreamSlice,
} from "../bytes"
import {
  assertReadable,
  assertWritable,
  assertWritableKey,
  type ToolContext,
} from "../context"
import {
  has,
  jsonOutput,
  optionalBoolean,
  optionalNumber,
  optionalString,
  required,
  str,
  takeString,
  ToolError,
  type ToolArgs,
  type ToolOutput,
} from "../result"

export const UPLOAD_TOO_LARGE = `Content larger than ${Math.floor(MCP_MAX_UPLOAD_BYTES / 1000000)} MB (MCP cap). Use the web UI or API scripts.`

/** Bytes as the legacy inline payload: UTF-8 text when it is text, else base64. */
export function inlinePayload(
  bytes: Uint8Array,
  contentType: string
): {
  size: number
  contentType: string
  encoding: "utf8" | "base64"
  content: string
} {
  const type = withUtf8Charset(contentType || "application/octet-stream")
  if (isUtf8Text(bytes)) {
    return {
      size: bytes.byteLength,
      contentType: type,
      encoding: "utf8",
      content: new TextDecoder("utf-8").decode(bytes),
    }
  }
  return {
    size: bytes.byteLength,
    contentType: type,
    encoding: "base64",
    content: encodeBase64(bytes),
  }
}

/** Clamp `partSize` to 1 B – 1 MiB (default 1 MiB) and check `part` against the size. */
function pagePlan(
  size: number,
  part: number | undefined,
  partSize: number | undefined
) {
  const chunkSize = Math.min(
    Math.max(Math.floor(partSize ?? MCP_DOWNLOAD_PART_SIZE), 1),
    MCP_DOWNLOAD_PART_SIZE
  )
  const totalParts = Math.ceil(size / chunkSize)
  const index = Math.floor(part ?? 1)
  if (index < 1 || index > totalParts)
    throw new ToolError(`part 需在 1-${totalParts}（共 ${totalParts} 片）`)
  const offset = (index - 1) * chunkSize
  return {
    index,
    totalParts,
    offset,
    length: Math.min(chunkSize, size - offset),
  }
}

/** One base64 page of a file of known `size` (`path` is echoed as given). */
export async function filePage(
  env: Env,
  key: string,
  path: string,
  size: number,
  part: number | undefined,
  partSize: number | undefined
): Promise<McpDownloadPart> {
  const plan = pagePlan(size, part, partSize)
  const object = await openFile(env, key, {
    offset: plan.offset,
    length: plan.length,
  })
  const bytes = new Uint8Array(await object.arrayBuffer())
  return {
    path,
    size,
    part: plan.index,
    totalParts: plan.totalParts,
    offset: plan.offset,
    length: bytes.byteLength,
    encoding: "base64",
    content: encodeBase64(bytes),
  }
}

/* ------------------------------------------------------------------------------------------ */
/* upload                                                                                      */

async function multipartUpload(
  env: Env,
  key: string,
  bytes: Uint8Array,
  contentType: string
): Promise<MultipartCompleteResponse> {
  if (isInternalKey(key)) throw badRequest("禁止写入内部目录", "internal_path")
  if ((await new Storage(env.BUCKET).stat(key))?.kind === "dir")
    throw conflict("目标已存在且为目录，无法覆盖")
  const { uploadId } = await createMultipart(env, { key, contentType })
  try {
    const parts: R2UploadedPart[] = []
    for (
      let offset = 0, partNumber = 1;
      offset < bytes.byteLength;
      partNumber++
    ) {
      const chunk = bytes.subarray(
        offset,
        Math.min(offset + MCP_UPLOAD_PART_SIZE, bytes.byteLength)
      )
      parts.push(
        await uploadPart(env, {
          key,
          uploadId,
          partNumber,
          body: chunk,
          size: chunk.byteLength,
        })
      )
      offset += chunk.byteLength
    }
    const object = await completeMultipart(env, { key, uploadId, parts })
    return { key: object.key, size: object.size, etag: object.httpEtag ?? "" }
  } catch (error) {
    await abortMultipart(env, { key, uploadId }).catch(() => undefined)
    throw error
  }
}

export async function uploadTool(
  ctx: ToolContext,
  args: ToolArgs
): Promise<ToolOutput> {
  const rawName = str(args, "name")
  if (!rawName) throw new ToolError("name is required")
  if (!has(args, "content")) throw new ToolError("content is required")
  const decoded = decodeContent(
    takeString(args, "content"),
    optionalString(args, "encoding")
  )
  if (!decoded.ok) throw new ToolError(decoded.error)
  const bytes = decoded.bytes
  if (bytes.byteLength > MCP_MAX_UPLOAD_BYTES)
    throw new ToolError(UPLOAD_TOO_LARGE)

  assertWritable(ctx)
  const folder = expectKey(normalizeFolderPrefix(str(args, "path")), {
    internal: "禁止写入内部目录",
  })
  assertWritableKey(ctx, folder.replace(/\/$/, ""))
  const name = sanitizeUploadName(rawName)
  if (!name) throw badRequest("文件名无效")
  const contentType = contentTypeFromName(name) ?? "application/octet-stream"

  // Above 1 MiB: multipart (always replaces, like legacy; `overwrite` applies to inline uploads).
  if (bytes.byteLength > MCP_MAX_BYTES) {
    return jsonOutput(
      await multipartUpload(ctx.env, `${folder}${name}`, bytes, contentType)
    )
  }
  if (bytes.byteLength === 0) throw badRequest("文件内容为空")
  return jsonOutput(
    await uploadToFolder(ctx.env, {
      folder,
      name,
      body: bytes,
      size: bytes.byteLength,
      contentType,
      overwrite: optionalBoolean(args, "overwrite") === true,
    })
  )
}

/* ------------------------------------------------------------------------------------------ */
/* download                                                                                    */

export async function downloadTool(
  ctx: ToolContext,
  args: ToolArgs
): Promise<ToolOutput> {
  const path = required(args, "path")
  const part = optionalNumber(args, "part")
  const partSize = optionalNumber(args, "partSize")

  if (part !== undefined || partSize !== undefined) {
    const key = expectKey(normalizeKey(path))
    assertReadable(ctx, key, "文件不存在")
    const stat = await new Storage(ctx.env.BUCKET).stat(key)
    if (!stat) throw notFound("文件不存在")
    if (stat.kind !== "file" || stat.object.size <= 0) {
      throw new ToolError("无法确定文件大小（目录或空文件不支持分页下载）")
    }
    return jsonOutput(
      await filePage(ctx.env, key, path, stat.object.size, part, partSize)
    )
  }

  const key = expectKey(normalizeFileKey(path), {
    directory: DIRECTORY_DOWNLOAD,
  })
  assertReadable(ctx, key, "文件不存在")
  const object = await openFile(ctx.env, key)
  if (object.size > MCP_MAX_BYTES) {
    await object.body.cancel()
    throw new ToolError(
      `File larger than 1 MiB (${object.size} bytes). Pass part=1 to page through it, or use the web UI.`
    )
  }
  const payload = inlinePayload(
    new Uint8Array(await object.arrayBuffer()),
    object.httpMetadata?.contentType ?? ""
  )
  const body: McpDownloadInline = { path, ...payload }
  if (payload.encoding === "base64")
    body.note = "binary content encoded as base64"
  return jsonOutput(body)
}

/* ------------------------------------------------------------------------------------------ */
/* zip                                                                                         */

export async function zipTool(
  ctx: ToolContext,
  args: ToolArgs
): Promise<ToolOutput> {
  const path = required(args, "path")
  const part = optionalNumber(args, "part")
  const partSize = optionalNumber(args, "partSize")
  const key = expectKey(normalizeKey(path))
  assertReadable(ctx, key, "路径不存在")

  // The size is known before a byte is read, so oversized archives are refused up front.
  const archive = await archiveKey(ctx.env, key)
  const { filename, size } = archive
  const contentType = "application/zip"
  const refuse = async (message: string): Promise<never> => {
    await archive.stream.cancel().catch(() => undefined)
    throw new ToolError(message)
  }
  if (size > MCP_MAX_UPLOAD_BYTES) {
    return refuse(
      `Zip larger than ${Math.floor(MCP_MAX_UPLOAD_BYTES / 1000000)} MB (${size} bytes). Use GET /api/archive?path= with an API key (curl -o), or zip a smaller folder.`
    )
  }

  if (part === undefined && partSize === undefined) {
    if (size > MCP_MAX_BYTES) {
      return refuse(
        `Zip larger than 1 MiB (${size} bytes). Pass part=1 to page through it, or curl GET /api/archive?path=.`
      )
    }
    const bytes = await readStreamSlice(archive.stream, 0, size)
    const body: McpZipInline = {
      path,
      filename,
      size,
      contentType,
      encoding: "base64",
      content: encodeBase64(bytes),
      note: "zip archive encoded as base64",
    }
    return jsonOutput(body)
  }

  if (size === 0) return refuse("空压缩包，无法分页")
  let plan: ReturnType<typeof pagePlan>
  try {
    plan = pagePlan(size, part, partSize)
  } catch (error) {
    return refuse((error as Error).message)
  }
  const slice = await readStreamSlice(archive.stream, plan.offset, plan.length)
  const body: McpZipPart = {
    path,
    filename,
    size,
    contentType,
    part: plan.index,
    totalParts: plan.totalParts,
    offset: plan.offset,
    length: slice.byteLength,
    encoding: "base64",
    content: encodeBase64(slice),
  }
  return jsonOutput(body)
}
