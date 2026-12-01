/**
 * Uploads (`/api/upload`, legacy contract). One implementation backs this endpoint, the WebDAV
 * `?uploads` extension and MCP (worker/services/uploads).
 *
 * Single request (body < 100 MB, else 413):
 *   POST /api/upload?path=<folder>/[&overwrite=1]
 *        multipart field `file`, or raw body + `X-File-Name` (percent-encoded names accepted)
 *        → 201 UploadResponse. Without overwrite a taken name becomes `name (2).ext`.
 *        409 when overwriting a directory.
 *
 * Multipart (every part except the last ≥ 5 MiB, ≤ 10,000 parts):
 *   POST   /api/upload?uploads&path=<file key>                      → 201 MultipartCreateResponse
 *   PUT    /api/upload?path=<file key>&uploadId=&partNumber=<1..>   raw body → MultipartPartResponse
 *   POST   /api/upload?path=<file key>&uploadId=  MultipartCompleteRequest → MultipartCompleteResponse
 *   DELETE /api/upload?path=<file key>&uploadId=                    → 204 (idempotent)
 *
 * v2 additions: header `X-File-Mtime` (ms since epoch) is stored as customMetadata.mtime on single
 * uploads and on multipart create. Parent folders are created as needed. Bodies stream into R2; a
 * raw body without Content-Length is accepted. Creating a multipart upload onto an existing folder
 * is a 409. Multipart failures keep the legacy 400 status; the JSON error `code` tells them apart
 * (`upload_not_found` = start over).
 */

export interface UploadResponse {
  key: string
  name: string
  size: number
  /** Folder prefix the file landed in ("/" for the root). */
  path: string
  overwritten: boolean
}

export interface MultipartCreateResponse {
  key: string
  uploadId: string
}

export interface MultipartPart {
  partNumber: number
  etag: string
}

export type MultipartPartResponse = MultipartPart

export interface MultipartCompleteRequest {
  /** Ascending, unique part numbers. */
  parts: MultipartPart[]
}

export interface MultipartCompleteResponse {
  key: string
  size: number
  /** Quoted HTTP ETag. */
  etag: string
}
