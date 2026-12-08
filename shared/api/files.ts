/**
 * File operations (legacy Open API contract, docs/API.md). Error bodies follow
 * shared/api/errors.ts; the legacy plain-text messages are kept for non-JSON clients.
 *
 * Auth: owner (session or Basic) or a token with scope "api" (feature flag `apiKey` on), unless
 * noted. Token `root` confinement and `readOnly` apply. Paths are raw keys (never URL-decoded
 * twice); internal `_$flaredrive$` keys are rejected with 400.
 *
 * GET    /api/list?path=&limit=&cursor=&media=   → ListResponse
 *        path "" = root. limit 1–1000 ⇒ single page + nextCursor; no limit ⇒ the whole folder.
 *        400 path is a file ("path 是文件，请使用 /api/download 下载") | 404 "目录不存在"
 *        | 400 "limit 需为 1-1000 的整数"
 * GET    /api/stat?path=                         → StatResponse | 404 "文件不存在"
 * GET    /api/download?path=                     → bytes (Range → 206, attachment) | 400 dir | 404
 * POST   /api/mkdir {path} | ?path=              → MkdirResponse 201 created / 200 existed | 409 file
 * POST   /api/rename RenameRequest               → RenameResponse | 409 target exists
 * POST   /api/copy RenameRequest                 → CopyResponse (files only) | 409
 * DELETE /api/delete?path=&soft=1                → DeleteResponse (soft ⇒ trash)
 * POST   /api/backup?path= | {path}              → BackupResponse (renames to name.conflict-<UTC>)
 * GET    /api/search?q=&limit=&cursor=&prefix=&match= → SearchResponse (owner or token)
 *        match: (none) substring of the full key · `name` exact file name · `filename` substring
 *        of the file name (v2; the web app's search box). Results stop at exactly `limit` (1–500);
 *        pass `nextCursor` back as `cursor` while `hasMore`.
 * POST   /api/counts {paths}                     → CountsResponse (owner only; tokens 401)
 *        v2: a folder's marker and its prefix count once.
 * GET    /api/archive?path=  | POST {keys, base?} → application/zip stream with Content-Length
 *        POST also accepts a urlencoded form (`keys` = JSON array, `base`) for native downloads.
 *        ZIP64 when needed; at most 8000 entries (400 too_many_objects).
 *
 * Trees larger than MAX_TREE_OBJECTS objects are rejected with 400 before anything changes.
 */
import type { MediaInfo } from "./photos"

export interface ListItem {
  key: string
  name: string
  /** 0 for directories. */
  size: number
  isDir: boolean
  /** ISO upload time; null for prefix-only (virtual) directories. */
  uploaded: string | null
  /** Alias of `uploaded` (legacy). */
  updated: string | null
  /** Quoted HTTP ETag; null for virtual directories. */
  etag: string | null
  /** v2 additions (optional so legacy-shaped fixtures stay valid). */
  contentType?: string
  /** v1 thumbnail digest (customMetadata.thumbnail). */
  thumbnail?: string
  /** Logical modification time (customMetadata.mtime), ISO 8601. */
  mtime?: string
  /** Present with `?media=1` when the photo index knows this file. */
  media?: MediaInfo
}

export interface ListResponse {
  items: ListItem[]
  nextCursor?: string
}

export interface FileStat {
  key: string
  kind: "file"
  size: number
  etag: string | null
  uploaded: string | null
  contentType: string
  /** v2 additions */
  mtime?: string
  thumbnail?: string
}

export type StatResponse =
  FileStat | { key: string; kind: "directory"; marker: boolean }

export interface MkdirRequest {
  path: string
}

export interface MkdirResponse {
  key: string
  created: boolean
  /** Set when the folder already existed. */
  existed?: "directory" | "prefix"
}

export interface RenameRequest {
  from: string
  to: string
  overwrite?: boolean
}

export interface RenameResponse {
  from: string
  to: string
  kind?: "directory"
}

export interface CopyResponse {
  from: string
  to: string
  copied: true
}

export interface DeleteResponse {
  key: string
  deleted: true
  soft?: true
  /** Trash record id (same as GET /api/trash `trashKey`) for soft deletes. */
  trashKey?: string
  kind?: "directory"
}

export interface BackupResponse {
  from: string
  to: string
  kind?: "directory"
}

export interface SearchItem {
  key: string
  size: number
  uploaded: string
  contentType: string
  /** v1 thumbnail digest or "". */
  thumbnail: string
  /** v2: quoted HTTP ETag (as in `/api/list`), so clients can show v2 thumbnails. */
  etag?: string
}

export interface SearchResponse {
  items: SearchItem[]
  hasMore: boolean
  nextCursor?: string
}

export interface CountsRequest {
  paths: string[]
}

export interface CountsResponse {
  /** Direct children per folder; 0 for missing folders. */
  counts: Record<string, number>
}

export interface ArchiveRequest {
  keys: string[]
  /** Folder the selection lives in: entry paths become relative to it and the zip is `<folder>.zip`. */
  base?: string
}

/** `GET /api/file-link?path=` (owner): a read-only link to one file, valid until `expiresAt`. */
export interface FileLinkResponse {
  /** `/webdav/{key}?exp=…&sig=…`, relative to the instance origin. */
  url: string
  /** ISO time; at least one hour after the request, at most two. */
  expiresAt: string
}
