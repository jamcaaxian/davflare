/**
 * File operations Open API (shared/api/files.ts). This module owns `/api/list` and `/api/stat`;
 * the files slice fills in the remaining endpoints declared at the bottom.
 */
import type { ListItem, ListResponse, StatResponse } from "@shared/api/files"
import type { PhotoIndexFile } from "@shared/api/photos"
import { LIST_PAGE_MAX, META } from "@shared/constants"
import { normalizeFolderPrefix, normalizeKey } from "@shared/paths"
import { assertWithinRoot, requireScope } from "../core/auth"
import { badRequest, expectKey, json, notFound, notImplemented } from "../core/http"
import {
  isDirectoryMarker,
  isValidThumbnailDigest,
  logicalMtime,
  Storage,
  type Entry,
} from "../core/storage"
import { parseIntParam } from "../core/validate"
import { createRouter } from "../hono"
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

/*
 * Slice: files. Remaining endpoints (contract: shared/api/files.ts + legacy/functions/api/*.ts):
 *   GET /download (Range/206, attachment, CSP hardening)   POST /mkdir   POST /rename (dirs via
 *   Storage.moveTree)   POST /copy (files)   DELETE /delete (hard via Storage.deleteTree/deleteObjects,
 *   soft=1 via services/trash)   GET /search   POST /backup   POST /counts (owner only; tokens 401).
 * Every mutation: requireScope(p, "api") + requireWritable(p) + assertWithinRoot(p, key).
 */
for (const [method, path] of [
  ["get", "/download"],
  ["post", "/mkdir"],
  ["post", "/rename"],
  ["post", "/copy"],
  ["delete", "/delete"],
  ["get", "/search"],
  ["post", "/backup"],
  ["post", "/counts"],
] as const) {
  filesRoutes.on(method.toUpperCase(), path, () => {
    throw notImplemented(`/api${path}`)
  })
}
