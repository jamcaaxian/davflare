/**
 * Photos: media across the drive + the per-folder photo metadata index. New in v2.
 *
 * GET  /api/photos?prefix=&cursor=&limit=   owner/token(api) → 200 PhotosResponse
 *      Walks user keys under `prefix` (default: whole drive) in key order, skipping the internal
 *      tree, `sites/` and directory markers; keeps image/video objects (by content type or
 *      extension). `limit` 1–1000 (default 500). Items carry `media` when the photo index knows them.
 * POST /api/photos/meta                      owner, PhotoMetaRequest → 200 { updated: number }
 *      Merges entries into `_$flaredrive$/photo-index/{sha256(dir)}.json` (ETag-conditional retry).
 */

/** What the UI needs to lay out and label a photo before its pixels arrive. */
export interface MediaInfo {
  /** Display width/height after EXIF orientation is applied. */
  w: number
  h: number
  /** Capture time (ISO 8601), when known (EXIF DateTimeOriginal or video creation time). */
  taken?: string
  /** Video/audio duration. */
  durationMs?: number
}

export interface PhotoMetaEntry extends MediaInfo {
  /** ETag (unquoted) of the object this entry describes; stale entries are ignored. */
  etag: string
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
