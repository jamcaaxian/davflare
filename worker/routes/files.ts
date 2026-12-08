/**
 * File operations Open API (shared/api/files.ts). This module owns `/api/list` and `/api/stat`;
 * the files slice fills in the remaining endpoints declared at the bottom.
 */
import type {
  CountsResponse,
  FileLinkResponse,
  SearchResponse,
} from "@shared/api/files"
import { LIST_PAGE_MAX } from "@shared/constants"
import {
  basename,
  isWithinRoot,
  normalizeFileKey,
  normalizeFolderPrefix,
  normalizeKey,
} from "@shared/paths"
import {
  assertWithinRoot,
  principalRoot,
  requireOwner,
  requireScope,
  requireWritable,
  type Principal,
} from "../core/auth"
import { signFileLink } from "../core/auth/fileLinks"
import { hasOwnerCredentials } from "../core/auth/ownerKey"
import { withUtf8Charset } from "../core/contentType"
import { contentDisposition } from "../core/disposition"
import { badRequest, expectKey, HttpError, json, pathError } from "../core/http"
import { logicalMtime } from "../core/storage"
import {
  isRecord,
  isTruthyParam,
  parseIntParam,
  readJson,
  stringField,
} from "../core/validate"
import { createRouter } from "../hono"
import {
  backupEntry,
  copyEntry,
  countChildren,
  deleteEntry,
  DIRECTORY_DOWNLOAD,
  listFolder,
  makeDirectory,
  MAX_COUNT_PATHS,
  openFile,
  parseMoveInput,
  renameEntry,
  searchLimit,
  searchObjects,
  statEntry,
  type MoveInput,
  type SearchMatch,
} from "../services/files"

export const filesRoutes = createRouter()

filesRoutes.get("/list", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  const url = new URL(c.req.url)
  const folder = expectKey(normalizeFolderPrefix(url.searchParams.get("path")))
  assertWithinRoot(principal, folder.replace(/\/$/, ""))

  const limit = parseIntParam(url.searchParams.get("limit"), 1, LIST_PAGE_MAX)
  if (limit === undefined)
    throw badRequest(`limit 需为 1-${LIST_PAGE_MAX} 的整数`)
  return json(
    await listFolder(c.env, {
      folder,
      limit,
      cursor: url.searchParams.get("cursor") || undefined,
      media: url.searchParams.get("media") === "1",
    })
  )
})

filesRoutes.get("/stat", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  const key = expectKey(
    normalizeKey(new URL(c.req.url).searchParams.get("path"))
  )
  assertWithinRoot(principal, key)
  return json(await statEntry(c.env, key))
})

// —— remaining Open API file endpoints (contract: shared/api/files.ts, legacy/functions/api/*.ts) ——
// Every mutation: requireScope(p, "api") + requireWritable(p) + assertWithinRoot(p, key).

/**
 * JSON body of endpoints that also take query params. Like legacy, it is only parsed for
 * `application/json`; a broken body is a 400 ("无法解析 JSON") or ignored (mkdir).
 */
async function optionalJsonBody(
  request: Request,
  onInvalid: "error" | "ignore"
): Promise<Record<string, unknown>> {
  if (
    !(request.headers.get("Content-Type") ?? "")
      .toLowerCase()
      .includes("application/json")
  )
    return {}
  try {
    const parsed = await readJson(request)
    return isRecord(parsed) ? parsed : {}
  } catch (error) {
    if (error instanceof HttpError && error.status === 413) throw error
    if (onInvalid === "ignore") return {}
    throw badRequest("无法解析 JSON")
  }
}

function readMoveInput(url: URL, body: Record<string, unknown>): MoveInput {
  return parseMoveInput(
    url.searchParams.get("from") || stringField(body, "from") || null,
    url.searchParams.get("to") || stringField(body, "to") || null,
    isTruthyParam(url.searchParams.get("overwrite")) ||
      isTruthyParam(body.overwrite)
  )
}

filesRoutes.get("/download", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  const key = expectKey(
    normalizeFileKey(new URL(c.req.url).searchParams.get("path")),
    {
      directory: DIRECTORY_DOWNLOAD,
    }
  )
  assertWithinRoot(principal, key)

  // Invalid, multi-part or unsatisfiable ranges fall back to the whole file (legacy) instead of a 500.
  let range = parseByteRange(c.req.header("Range"))
  let object: R2ObjectBody
  try {
    object = await openFile(c.env, key, range)
  } catch (error) {
    if (error instanceof HttpError || !range) throw error
    range = undefined
    object = await openFile(c.env, key)
  }

  const headers = new Headers({
    "Content-Type": withUtf8Charset(
      object.httpMetadata?.contentType || "application/octet-stream"
    ),
    "Content-Disposition": contentDisposition(
      // eslint-disable-next-line no-control-regex
      basename(key).replace(/[\u0000-\u001f]/g, ""),
      "attachment",
      "download"
    ),
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Last-Modified": logicalMtime(object).toUTCString(),
  })
  if (object.httpEtag) headers.set("ETag", object.httpEtag)

  const served = range ? rangeBounds(range, object.size) : null
  if (served) {
    headers.set(
      "Content-Range",
      `bytes ${served.offset}-${served.end}/${object.size}`
    )
    headers.set("Content-Length", String(served.end - served.offset + 1))
    return new Response(object.body, { status: 206, headers })
  }
  if (range) {
    // R2 accepted a range we cannot serve as 206 (e.g. past the end): send the whole file instead.
    await object.body.cancel()
    const full = await openFile(c.env, key)
    headers.set("Content-Length", String(full.size))
    return new Response(full.body, { status: 200, headers })
  }
  headers.set("Content-Length", String(object.size))
  return new Response(object.body, { status: 200, headers })
})

/**
 * A short-lived, read-only link to one file (core/auth/fileLinks.ts), for players that cannot send
 * credentials: the extension's drive view streams video, audio and PDFs through it with Range.
 * Owner only; the file is not looked up (a link to a missing file answers 404 when used).
 */
filesRoutes.get("/file-link", async (c) => {
  requireOwner(c.get("principal"))
  if (!hasOwnerCredentials(c.env))
    throw new HttpError(403, "not_enabled", "WebDAV protocol is not enabled")
  const key = expectKey(
    normalizeFileKey(new URL(c.req.url).searchParams.get("path"))
  )
  const response: FileLinkResponse = await signFileLink(c.env, key)
  return json(response, 200, { "Cache-Control": "no-store" })
})

/** A single `bytes=` range (`a-b`, `a-`, `-n`); anything else means "send the whole file". */
export function parseByteRange(
  header: string | undefined
): R2Range | undefined {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? "")
  if (!match) return undefined
  const [, start = "", end = ""] = match
  if (start === "" && end === "") return undefined
  if (start === "") return Number(end) > 0 ? { suffix: Number(end) } : undefined
  const offset = Number(start)
  if (end === "") return { offset }
  const last = Number(end)
  return last >= offset ? { offset, length: last - offset + 1 } : undefined
}

/** Inclusive byte bounds of `range` within `size`, or null when it is not satisfiable. */
function rangeBounds(
  range: R2Range,
  size: number
): { offset: number; end: number } | null {
  if (size === 0) return null
  if ("suffix" in range && typeof range.suffix === "number") {
    return { offset: Math.max(size - range.suffix, 0), end: size - 1 }
  }
  const { offset = 0, length } = range as { offset?: number; length?: number }
  if (offset >= size) return null
  return {
    offset,
    end: Math.min(
      length === undefined ? size - 1 : offset + length - 1,
      size - 1
    ),
  }
}

filesRoutes.post("/mkdir", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  requireWritable(principal)
  const request = c.req.raw
  let raw = request.headers.get("X-File-Path")
  if (!raw)
    raw = stringField(await optionalJsonBody(request, "ignore"), "path") ?? null
  if (!raw) raw = new URL(request.url).searchParams.get("path")
  const key = expectKey(normalizeKey(raw))
  assertWithinRoot(principal, key)
  const { status, body } = await makeDirectory(c.env, key)
  return json(body, status)
})

filesRoutes.post("/rename", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  requireWritable(principal)
  const input = readMoveInput(
    new URL(c.req.url),
    await optionalJsonBody(c.req.raw, "error")
  )
  assertWithinRoot(principal, input.from)
  assertWithinRoot(principal, input.to)
  return json(await renameEntry(c.env, input))
})

filesRoutes.post("/copy", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  requireWritable(principal)
  const input = readMoveInput(
    new URL(c.req.url),
    await optionalJsonBody(c.req.raw, "error")
  )
  assertWithinRoot(principal, input.from)
  assertWithinRoot(principal, input.to)
  return json(await copyEntry(c.env, input))
})

filesRoutes.delete("/delete", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  requireWritable(principal)
  const url = new URL(c.req.url)
  const key = expectKey(normalizeKey(url.searchParams.get("path")))
  assertWithinRoot(principal, key)
  return json(
    await deleteEntry(c.env, key, {
      soft: isTruthyParam(url.searchParams.get("soft")),
    })
  )
})

filesRoutes.get("/search", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  const url = new URL(c.req.url)
  const limit = searchLimit(url.searchParams.get("limit"))
  const matchParam = url.searchParams.get("match")
  const match: SearchMatch =
    matchParam === "name" || matchParam === "filename" ? matchParam : "contains"

  const body: SearchResponse = await searchObjects(c.env, {
    query: url.searchParams.get("q") ?? "",
    limit,
    cursor: url.searchParams.get("cursor") || undefined,
    prefix: confineSearchPrefix(
      principal,
      (url.searchParams.get("prefix") ?? "").replace(/^\/+/, "")
    ),
    match,
  })
  return json(body)
})

/**
 * A rooted token searches inside its root only. The root itself (or any ancestor, or no prefix)
 * becomes `root/` so the string prefix cannot reach siblings like `rootX/`; elsewhere is a 403.
 */
function confineSearchPrefix(principal: Principal, prefix: string): string {
  const root = principalRoot(principal)
  if (!root) return prefix
  const dir = prefix.replace(/\/+$/, "")
  if (dir && dir !== root && isWithinRoot(dir, root)) return prefix
  if (!dir || isWithinRoot(root, dir)) return `${root}/`
  assertWithinRoot(principal, dir)
  return prefix
}

filesRoutes.post("/backup", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  requireWritable(principal)
  const request = c.req.raw
  const body = await optionalJsonBody(request, "error")
  const raw =
    new URL(request.url).searchParams.get("path") ||
    stringField(body, "path") ||
    null
  if (!raw) throw pathError("missing")
  const from = expectKey(normalizeFileKey(raw))
  assertWithinRoot(principal, from)
  return json(await backupEntry(c.env, from))
})

filesRoutes.post("/counts", async (c) => {
  requireOwner(c.get("principal"))
  const body = await readJson(c.req.raw)
  const raw = isRecord(body) && Array.isArray(body.paths) ? body.paths : []
  const keys: string[] = []
  for (const value of raw.slice(0, MAX_COUNT_PATHS)) {
    const result = normalizeKey(String(value))
    if (result.ok) keys.push(result.key)
  }
  const response: CountsResponse = { counts: await countChildren(c.env, keys) }
  return json(response)
})
