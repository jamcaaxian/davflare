/**
 * Read side of the Open API (and MCP): folder listings, stat, and opening a file's body.
 * Legacy contract: shared/api/files.ts (`/api/list`, `/api/stat`, `/api/download`).
 */
import type {
  FileStat,
  ListItem,
  ListResponse,
  StatResponse,
} from "@shared/api/files"
import type { PhotoIndexFile } from "@shared/api/photos"
import { META } from "@shared/constants"
import { badRequest, notFound } from "../../core/http"
import {
  isDirectoryMarker,
  isValidThumbnailDigest,
  logicalMtime,
  Storage,
  type Entry,
} from "../../core/storage"
import type { Env } from "../../env"
import { mediaFor, readPhotoIndex } from "../photos/index-file"

function iso(date: Date): string {
  return Number.isNaN(date.getTime())
    ? new Date(0).toISOString()
    : date.toISOString()
}

/** v2 additions shared by list and stat (contentType, v1 thumbnail digest, logical mtime). */
function fileExtras(
  object: R2Object
): Pick<ListItem, "contentType" | "thumbnail" | "mtime"> {
  const extras: Pick<ListItem, "contentType" | "thumbnail" | "mtime"> = {
    contentType: object.httpMetadata?.contentType || "application/octet-stream",
  }
  const thumbnail = object.customMetadata?.[META.thumbnail]
  if (isValidThumbnailDigest(thumbnail)) extras.thumbnail = thumbnail
  if (object.customMetadata?.[META.mtime])
    extras.mtime = iso(logicalMtime(object))
  return extras
}

export function toListItem(
  entry: Entry,
  index: PhotoIndexFile | null = null
): ListItem {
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
export function compareListNames(
  a: { isDir: boolean; name: string },
  b: { isDir: boolean; name: string }
): number {
  if (a.isDir !== b.isDir) return a.isDir ? -1 : 1
  return a.name.localeCompare(b.name, "zh")
}

export interface ListFolderInput {
  /** Listing prefix: `""` (root) or `"a/b/"`. */
  folder: string
  /** One R2 page of at most `limit` entries, or `null` for the whole folder. */
  limit: number | null
  cursor?: string
  /** Merge photo-index media info (`?media=1`). */
  media?: boolean
  /** Leave out entries the caller may not see (a rooted token listing an ancestor of its root). */
  visible?: (key: string) => boolean
}

/** `GET /api/list`: 400 when the path is a file, 404 "目录不存在" for a missing folder. */
export async function listFolder(
  env: Env,
  input: ListFolderInput
): Promise<ListResponse> {
  const dirKey = input.folder.replace(/\/$/, "")
  const storage = new Storage(env.BUCKET)
  let folderHead: R2Object | null = null
  if (dirKey) {
    folderHead = await storage.head(dirKey)
    if (folderHead && !isDirectoryMarker(folderHead)) {
      throw badRequest(
        "path 是文件，请使用 /api/download 下载",
        "not_a_directory"
      )
    }
  }

  let entries: Entry[]
  let nextCursor: string | undefined
  if (input.limit !== null) {
    const page = await storage.listChildren(input.folder, {
      cursor: input.cursor,
      limit: input.limit,
    })
    entries = page.entries
    nextCursor = page.cursor
  } else {
    entries = await storage.listAllChildren(input.folder)
  }
  if (dirKey && folderHead === null && entries.length === 0 && !nextCursor)
    throw notFound("目录不存在")

  const visible = input.visible
  if (visible) entries = entries.filter((entry) => visible(entry.key))
  const index = input.media ? await readPhotoIndex(env.BUCKET, dirKey) : null
  const items = entries
    .map((entry) => toListItem(entry, index))
    .sort(compareListNames)
  return nextCursor ? { items, nextCursor } : { items }
}

/** `GET /api/stat`: 404 "文件不存在". */
export async function statEntry(env: Env, key: string): Promise<StatResponse> {
  const stat = await new Storage(env.BUCKET).stat(key)
  if (!stat) throw notFound("文件不存在")
  if (stat.kind === "dir")
    return { key, kind: "directory", marker: stat.marker !== null }
  return fileStat(key, stat.object)
}

/** A file's `/api/stat` answer, from its object (also the shares list's `target`). */
export function fileStat(key: string, object: R2Object): FileStat {
  const extras = fileExtras(object)
  return {
    key,
    kind: "file",
    size: object.size,
    etag: object.httpEtag ?? null,
    uploaded: object.uploaded ? iso(object.uploaded) : null,
    contentType: extras.contentType ?? "application/octet-stream",
    ...(extras.mtime ? { mtime: extras.mtime } : {}),
    ...(extras.thumbnail ? { thumbnail: extras.thumbnail } : {}),
  }
}

export const DIRECTORY_DOWNLOAD = "不能下载目录，请逐个文件下载"

/**
 * A file's body (optionally a byte range): 404 "文件不存在"; 400 for folders (markers and
 * prefix-only folders). R2 errors for unsatisfiable ranges propagate unchanged.
 */
export async function openFile(
  env: Env,
  key: string,
  range?: R2Range
): Promise<R2ObjectBody> {
  const object = await env.BUCKET.get(key, range ? { range } : undefined)
  if (!object) {
    if (await new Storage(env.BUCKET).hasChildren(key))
      throw badRequest(DIRECTORY_DOWNLOAD, "is_directory")
    throw notFound("文件不存在")
  }
  if (isDirectoryMarker(object)) {
    if ("body" in object) await object.body.cancel()
    throw badRequest(DIRECTORY_DOWNLOAD, "is_directory")
  }
  if (!("body" in object) || !object.body) throw notFound("文件不存在")
  return object
}
