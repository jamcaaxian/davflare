/**
 * File request links ("collect") — write-only anonymous uploads into one folder
 * (legacy contract: legacy/functions/api/collects.ts, legacy/functions/_collect*.ts,
 * legacy/functions/collect/[[token]].ts, docs/API.md "File request links").
 *
 * Management (owner session/Basic or a token with scope "api"; 401 "Unauthorized" otherwise):
 *   GET    /api/collects                          → CollectView[]   (bare array, newest first)
 *   POST   /api/collects  CreateCollectRequest    → 201 CollectView
 *          400 (internal or sites/ folder, folder path too long, expiry outside (0, 168] h)
 *          404 "文件夹不存在"
 *   PATCH  /api/collects?token=  { disabled: true } → 200 CollectView (one way; aborts uploads)
 *   DELETE /api/collects?token=                   → 204 (received files are kept)
 *
 * Anonymous side (the token is the credential; errors are `{ "error": CollectErrorCode }`):
 *   GET|HEAD /collect/{token}                     upload page (404 / 410 message pages)
 *   POST     /collect/{token}/create   CollectCreateRequest   → CollectCreateResponse
 *   PUT      /collect/{token}/part?uploadId=&partNumber=      raw bytes → CollectPartResponse
 *   POST     /collect/{token}/complete CollectCompleteRequest → CollectCompleteResponse
 *   POST     /collect/{token}/abort    { uploadId }           → 204
 */

export type CollectStatus = "active" | "expired" | "disabled"

export interface CollectLimits {
  maxFileBytes: number
  maxFiles: number
  maxTotalBytes: number
}

export interface CollectUsage {
  files: number
  bytes: number
}

export interface CollectView {
  token: string
  /** Absolute upload-page URL. */
  url: string
  /** Destination folder key. */
  folder: string
  /** Last segment of `folder`. */
  name: string
  note: string
  createdAt: string
  expiresAt: string
  disabledAt: string | null
  status: CollectStatus
  limits: CollectLimits
  usage: CollectUsage
  /** Uploads currently in flight. */
  pendingCount: number
}

export interface CreateCollectRequest {
  folder: string
  /** Default and maximum: COLLECT_MAX_EXPIRY_HOURS. */
  expiresInHours?: number
  /** Shown on the upload page; ≤ COLLECT_NOTE_MAX characters. */
  note?: string
}

export interface UpdateCollectRequest {
  disabled: true
}

export const COLLECT_MAX_EXPIRY_HOURS = 7 * 24
export const COLLECT_NOTE_MAX = 200
export const COLLECT_PART_SIZE = 10 * 1024 * 1024
export const COLLECT_MAX_FILE_BYTES = 100 * 1024 * 1024
export const COLLECT_MAX_FILES = 200
export const COLLECT_MAX_TOTAL_BYTES = 2 * 1024 * 1024 * 1024
/** Uploads in flight per link. */
export const COLLECT_MAX_PENDING = 10

export type CollectErrorCode =
  | "not_found"
  | "expired"
  | "disabled"
  | "bad_request"
  | "empty_file"
  | "file_too_large"
  | "too_many_files"
  | "quota_exceeded"
  | "too_many_pending"
  | "folder_gone"
  | "unknown_upload"
  | "bad_part"
  | "length_required"
  | "part_too_large"
  | "incomplete_upload"
  | "size_mismatch"
  | "busy"
  | "store_failed"
  | "rate_limited"

export interface CollectErrorBody {
  error: CollectErrorCode
}

export interface CollectCreateRequest {
  name: string
  size: number
  type?: string
}

export interface CollectCreateResponse {
  uploadId: string
  partSize: number
  partCount: number
}

export interface CollectPartResponse {
  partNumber: number
  etag: string
}

export interface CollectCompleteRequest {
  uploadId: string
  parts: CollectPartResponse[]
}

/** The final file name is never returned (it would reveal existing names). */
export interface CollectCompleteResponse {
  ok: true
  size: number
  remainingFiles: number
  remainingBytes: number
}
