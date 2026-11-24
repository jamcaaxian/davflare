/**
 * File operations Open API (shared/api/files.ts). This module owns `/api/list` and `/api/stat`;
 * the files slice fills in the remaining endpoints declared at the bottom.
 */
import type { CountsResponse, ListItem, ListResponse, SearchResponse, StatResponse } from "@shared/api/files"
import type { PhotoIndexFile } from "@shared/api/photos"
import { LIST_PAGE_MAX, META } from "@shared/constants"
import { basename, isWithinRoot, normalizeFileKey, normalizeFolderPrefix, normalizeKey } from "@shared/paths"
import {
  assertWithinRoot,
  principalRoot,
  requireOwner,
  requireScope,
  requireWritable,
  type Principal,
} from "../core/auth"
import { withUtf8Charset } from "../core/contentType"
import { contentDisposition } from "../core/disposition"
import { badRequest, expectKey, HttpError, json, notFound, pathError } from "../core/http"
import {
  isDirectoryMarker,
  isValidThumbnailDigest,
  logicalMtime,
  Storage,
  type Entry,
} from "../core/storage"
import { isRecord, isTruthyParam, parseIntParam, readJson, stringField } from "../core/validate"
import { createRouter } from "../hono"
import {
  backupEntry,
  copyEntry,
  countChildren,
  deleteEntry,
  makeDirectory,
  MAX_COUNT_PATHS,
  renameEntry,
  searchObjects,
  type MoveInput,
  type SearchMatch,
} from "../services/files"
import { mediaFor, readPhotoIndex } from "../services/photos/index-file"

export const filesRoutes = createRouter()

function iso(date: Date): string {
  return Number.isNaN(date.getTime()) ? new Date(0).toISOString() : date.toISOString()
}

/** v2 additions shared by list and stat (contentType, v1 thumbnail digest, logical mtime). */
function fileExtras(object: R2Object): Pick<ListItem, "contentType" | "thumbnail" | "mtime"> {
  const extras: Pick<ListItem, "contentType" | "thumbnail" | "mtime"> = {
    contentType: object.httpMetadata?.contentType || "application/octet-stream",
  }
  const thumbnail = object.customMetadata?.[META.thumbnail]
  if (isValidThumbnailDigest(thumbnail)) extras.thumbnail = thumbnail
  if (object.customMetadata?.[META.mtime]) extras.mtime = iso(logicalMtime(object))
  return extras
}

export function toListItem(entry: Entry, index: PhotoIndexFile | null = null): ListItem {
  if (entry.kind === "dir") {
    const uploaded = entry.marker ? iso(entry.marker.uploaded) : null
    return {
      key: entry.key,
      name: entry.name,
      size: 0,
      isDir: true,
      uploaded,
      updated: uploaded,
      etag: entry.marker ? entry.marker.httpEtag : null,
    }
  }
  const { object } = entry
  const uploaded = iso(object.uploaded)
  const item: ListItem = {
    key: entry.key,
    name: entry.name,
    size: Number(object.size) || 0,
    isDir: false,
    uploaded,
    updated: uploaded,
    etag: object.httpEtag,
    ...fileExtras(object),
  }
  const media = mediaFor(index, entry.name, object.httpEtag)
  if (media) item.media = media
  return item
}

/** Directories first, then names in Chinese collation order (legacy). */
export function sortListItems(items: ListItem[]): ListItem[] {
  return items.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1
    return a.name.localeCompare(b.name, "zh")
  })
}

filesRoutes.get("/list", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  const url = new URL(c.req.url)
  const folder = expectKey(normalizeFolderPrefix(url.searchParams.get("path")))
  const dirKey = folder.replace(/\/$/, "")
  assertWithinRoot(principal, dirKey)

  const limit = parseIntParam(url.searchParams.get("limit"), 1, LIST_PAGE_MAX)
  if (limit === undefined) throw badRequest(`limit 需为 1-${LIST_PAGE_MAX} 的整数`)
  const cursor = url.searchParams.get("cursor") || undefined

  const storage = new Storage(c.env.BUCKET)
  let folderHead: R2Object | null = null
  if (dirKey) {
    folderHead = await storage.head(dirKey)
    if (folderHead && !isDirectoryMarker(folderHead)) {
      throw badRequest("path 是文件，请使用 /api/download 下载", "not_a_directory")
    }
  }

  let entries: Entry[]
  let nextCursor: string | undefined
  if (limit !== null) {
    const page = await storage.listChildren(folder, { cursor, limit })
    entries = page.entries
    nextCursor = page.cursor
  } else {
    entries = await storage.listAllChildren(folder)
  }
  if (dirKey && folderHead === null && entries.length === 0 && !nextCursor) throw notFound("目录不存在")

  const index = url.searchParams.get("media") === "1" ? await readPhotoIndex(c.env.BUCKET, dirKey) : null
  const items = sortListItems(entries.map((entry) => toListItem(entry, index)))
  const body: ListResponse = nextCursor ? { items, nextCursor } : { items }
  return json(body)
})

filesRoutes.get("/stat", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  const key = expectKey(normalizeKey(new URL(c.req.url).searchParams.get("path")))
  assertWithinRoot(principal, key)
  const stat = await new Storage(c.env.BUCKET).stat(key)
  if (!stat) throw notFound("文件不存在")
  if (stat.kind === "dir") {
    const body: StatResponse = { key, kind: "directory", marker: stat.marker !== null }
    return json(body)
  }
  const { object } = stat
  const extras = fileExtras(object)
  const body: StatResponse = {
    key,
    kind: "file",
    size: object.size,
    etag: object.httpEtag ?? null,
    uploaded: object.uploaded ? iso(object.uploaded) : null,
    contentType: extras.contentType ?? "application/octet-stream",
    ...(extras.mtime ? { mtime: extras.mtime } : {}),
    ...(extras.thumbnail ? { thumbnail: extras.thumbnail } : {}),
  }
  return json(body)
})

// —— remaining Open API file endpoints (contract: shared/api/files.ts, legacy/functions/api/*.ts) ——
// Every mutation: requireScope(p, "api") + requireWritable(p) + assertWithinRoot(p, key).

/**
 * JSON body of endpoints that also take query params. Like legacy, it is only parsed for
 * `application/json`; a broken body is a 400 ("无法解析 JSON") or ignored (mkdir).
 */
async function optionalJsonBody(request: Request, onInvalid: "error" | "ignore"): Promise<Record<string, unknown>> {
  if (!(request.headers.get("Content-Type") ?? "").toLowerCase().includes("application/json")) return {}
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
  const fromRaw = url.searchParams.get("from") || stringField(body, "from") || null
  const toRaw = url.searchParams.get("to") || stringField(body, "to") || null
  if (!fromRaw) throw badRequest("缺少 from 参数", "missing_path")
  const from = expectKey(normalizeFileKey(fromRaw))
  if (!toRaw) throw badRequest("缺少 to 参数", "missing_path")
  const to = expectKey(normalizeFileKey(toRaw))
  if (from === to) throw badRequest("from 与 to 不能相同")
  return {
    from,
    to,
    overwrite: isTruthyParam(url.searchParams.get("overwrite")) || isTruthyParam(body.overwrite),
  }
}

const DIRECTORY_DOWNLOAD = "不能下载目录，请逐个文件下载"

filesRoutes.get("/download", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  const key = expectKey(normalizeFileKey(new URL(c.req.url).searchParams.get("path")), {
    directory: DIRECTORY_DOWNLOAD,
  })
  assertWithinRoot(principal, key)

  // Invalid, multi-part or unsatisfiable ranges fall back to the whole file (legacy) instead of a 500.
  let range = parseByteRange(c.req.header("Range"))
  let object: R2ObjectBody | R2Object | null
  try {
    object = await c.env.BUCKET.get(key, range ? { range } : undefined)
  } catch {
    range = undefined
    object = await c.env.BUCKET.get(key)
  }
  if (!object) {
    if (await new Storage(c.env.BUCKET).hasChildren(key)) throw badRequest(DIRECTORY_DOWNLOAD, "is_directory")
    throw notFound("文件不存在")
  }
  if (isDirectoryMarker(object)) throw badRequest(DIRECTORY_DOWNLOAD, "is_directory")
  if (!("body" in object) || !object.body) throw notFound("文件不存在")

  const headers = new Headers({
    "Content-Type": withUtf8Charset(object.httpMetadata?.contentType || "application/octet-stream"),
    // eslint-disable-next-line no-control-regex
    "Content-Disposition": contentDisposition(basename(key).replace(/[\u0000-\u001f]/g, ""), "attachment", "download"),
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Last-Modified": logicalMtime(object).toUTCString(),
  })
  if (object.httpEtag) headers.set("ETag", object.httpEtag)

  const served = range ? rangeBounds(range, object.size) : null
  if (served) {
    headers.set("Content-Range", `bytes ${served.offset}-${served.end}/${object.size}`)
    headers.set("Content-Length", String(served.end - served.offset + 1))
    return new Response(object.body, { status: 206, headers })
  }
  if (range) {
    // R2 accepted a range we cannot serve as 206 (e.g. past the end): send the whole file instead.
    await object.body.cancel()
    const full = await c.env.BUCKET.get(key)
    if (!full || !("body" in full)) throw notFound("文件不存在")
    headers.set("Content-Length", String(full.size))
    return new Response(full.body, { status: 200, headers })
  }
  headers.set("Content-Length", String(object.size))
  return new Response(object.body, { status: 200, headers })
})

/** A single `bytes=` range (`a-b`, `a-`, `-n`); anything else means "send the whole file". */
export function parseByteRange(header: string | undefined): R2Range | undefined {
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
function rangeBounds(range: R2Range, size: number): { offset: number; end: number } | null {
  if (size === 0) return null
  if ("suffix" in range && typeof range.suffix === "number") {
    return { offset: Math.max(size - range.suffix, 0), end: size - 1 }
  }
  const { offset = 0, length } = range as { offset?: number; length?: number }
  if (offset >= size) return null
  return { offset, end: Math.min(length === undefined ? size - 1 : offset + length - 1, size - 1) }
}

filesRoutes.post("/mkdir", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  requireWritable(principal)
  const request = c.req.raw
  let raw = request.headers.get("X-File-Path")
  if (!raw) raw = stringField(await optionalJsonBody(request, "ignore"), "path") ?? null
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
  const input = readMoveInput(new URL(c.req.url), await optionalJsonBody(c.req.raw, "error"))
  assertWithinRoot(principal, input.from)
  assertWithinRoot(principal, input.to)
  return json(await renameEntry(c.env, input))
})

filesRoutes.post("/copy", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  requireWritable(principal)
  const input = readMoveInput(new URL(c.req.url), await optionalJsonBody(c.req.raw, "error"))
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
  return json(await deleteEntry(c.env, key, { soft: isTruthyParam(url.searchParams.get("soft")) }))
})

filesRoutes.get("/search", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  const url = new URL(c.req.url)
  const requested = Number(url.searchParams.get("limit") || "100")
  const limit = Number.isFinite(requested) ? Math.min(Math.max(Math.trunc(requested), 1), 500) : 100
  const matchParam = url.searchParams.get("match")
  const match: SearchMatch = matchParam === "name" || matchParam === "filename" ? matchParam : "contains"

  const body: SearchResponse = await searchObjects(c.env, {
    query: url.searchParams.get("q") ?? "",
    limit,
    cursor: url.searchParams.get("cursor") || undefined,
    prefix: confineSearchPrefix(principal, (url.searchParams.get("prefix") ?? "").replace(/^\/+/, "")),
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
  const raw = new URL(request.url).searchParams.get("path") || stringField(body, "path") || null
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
