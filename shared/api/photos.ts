/**
 * Photos: media across the drive + the per-folder photo metadata index. New in v2.
 *
 * GET  /api/photos?prefix=&cursor=&limit=   owner or token(api) → 200 PhotosResponse
 *      Walks user keys under `prefix` (default: whole drive, or the token's root) in key order and
 *      keeps image/video objects (by content type or extension). Skips directory markers, the
 *      internal tree and — when walking from the root — `sites/`. `limit` 1–1000 (default 500) is
 *      the number of objects scanned per page, so a page may hold fewer items; keep following
 *      `nextCursor` (opaque) until it is absent. Items carry `media` when the photo index knows them.
 * POST /api/photos/meta                      owner or a writable token(api), PhotoMetaRequest
 *      → 200 { updated }. Merges entries into `_$flaredrive$/photo-index/{sha256(dir)}.json`
 *      (ETag-conditional read-modify-write with retries). At most 1000 entries per request.
 */

/** What the UI needs to lay out and label a photo before its pixels arrive. */
export interface MediaInfo {
  /** Display width/height after EXIF orientation is applied. */
  w: number
  h: number
  /** Capture time (ISO 8601), when known (EXIF DateTimeOriginal or video creation time).
   *  Without a known UTC offset it is a floating local time (no `Z`/offset suffix). */
  taken?: string
  /** Video/audio duration. */
  durationMs?: number
  /**
   * The index entry predates reliable EXIF reading (no `v`) and carries no EXIF facts: viewers
   * re-read the EXIF once (Range requests) and rewrite the entry with `v`.
   */
  exifStale?: true
}

/** Revision of the client pipeline that writes photo-index entries (2: EXIF read correctly). */
export const PHOTO_META_VERSION = 2

export interface PhotoMetaEntry extends MediaInfo {
  /** ETag (unquoted) of the object this entry describes; stale entries are ignored. */
  etag: string
  /** `PHOTO_META_VERSION` of the writer; absent on entries written before EXIF was read correctly. */
  v?: number
  camera?: string
  lens?: string
  iso?: number
  fNumber?: number
  /** e.g. "1/250" */
  exposure?: string
  focalLength?: number
  gps?: { lat: number; lng: number }
}

export interface PhotoMetaRequest {
  /** Folder key (no trailing slash; "" = root). */
  dir: string
  /** Keyed by file name inside `dir`. */
  entries: Record<string, PhotoMetaEntry>
}

export interface PhotoMetaResponse {
  updated: number
}

/** Stored form of the per-folder index. */
export interface PhotoIndexFile {
  version: 1
  dir: string
  updatedAt: string
  entries: Record<string, PhotoMetaEntry>
}

export interface PhotoItem {
  key: string
  size: number
  uploaded: string
  /** Logical mtime (customMetadata.mtime) when present, ISO 8601. */
  mtime?: string
  /** Quoted HTTP ETag (same form as `/api/list`). */
  etag: string
  contentType: string
  /** v1 thumbnail digest, when the object has one. */
  thumbnail?: string
  media?: MediaInfo
}

export interface PhotosResponse {
  items: PhotoItem[]
  nextCursor?: string
}

export const PHOTOS_PAGE_DEFAULT = 500
export const PHOTOS_PAGE_MAX = 1000
export const PHOTO_META_MAX_ENTRIES = 1000

/* —— What counts as a photo or a video (shared by the Worker filter and the web pipeline) ———— */

export type MediaKind = "image" | "video"

const IMAGE_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "jfif",
  "png",
  "gif",
  "webp",
  "avif",
  "heic",
  "heif",
  "bmp",
  "tif",
  "tiff",
  "jxl",
  "dng",
  "cr2",
  "cr3",
  "nef",
  "arw",
  "orf",
  "rw2",
  "raf",
])
const VIDEO_EXTENSIONS = new Set([
  "mp4",
  "m4v",
  "mov",
  "webm",
  "mkv",
  "avi",
  "3gp",
  "mts",
  "m2ts",
  "ogv",
])

function extensionOf(name: string): string {
  const base = name.slice(name.lastIndexOf("/") + 1)
  const dot = base.lastIndexOf(".")
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : ""
}

/**
 * Photo or video by extension first (WebDAV clients often store generic content types), then by
 * content type. SVG is not a photo.
 */
export function mediaKindOf(
  name: string,
  contentType?: string | null
): MediaKind | null {
  const ext = extensionOf(name)
  if (IMAGE_EXTENSIONS.has(ext)) return "image"
  if (VIDEO_EXTENSIONS.has(ext)) return "video"
  const type = (contentType ?? "").split(";")[0]!.trim().toLowerCase()
  if (type === "image/svg+xml") return null
  if (type.startsWith("image/")) return "image"
  if (type.startsWith("video/")) return "video"
  return null
}
