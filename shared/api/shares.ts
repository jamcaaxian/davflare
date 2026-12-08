/**
 * Shares — `/api/shares` and the public `/share/{token}` (legacy contract:
 * legacy/functions/api/shares.ts, legacy/functions/share/[[token]].ts, docs/API.md "Shares").
 *
 *   GET    /api/shares                      → ShareSummary[]   (bare array, newest first; v2: file
 *                                              shares carry `target`, so no /api/stat per share)
 *   POST   /api/shares  CreateShareRequest  → 200 ShareSummary (files and folders)
 *          400 "Bad Request" | "提取码需为 4–32 位" | "有效期不合法" (v2: NaN/negative/huge hours)
 *          404 "File not found"
 *   DELETE /api/shares?token=               → 204 (idempotent)
 *   Auth: owner (session/Basic) or a token with scope "api"; otherwise 401 "Unauthorized".
 *   Tokens with a root only see, create and revoke shares inside it.
 *
 *   GET|HEAD /share/{token}                 landing page; 404 missing/revoked, 410 expired;
 *                                           extract-code form (200, 403 after a wrong code,
 *                                           429 when guessing too fast)
 *            ?download=1                    bytes as attachment (folders: zip)
 *            ?raw=1                         bytes inline for previewable types (CSP sandbox except
 *                                           PDF, nosniff, Range → 206)
 *            ?code=                         extract code in the URL (legacy links)
 *   POST     /share/{token}  form `code=`   → 303 + HttpOnly cookie scoped to /share/{token}
 */

import type { FileStat } from "./files"

export interface ShareSummary {
  token: string
  /** Shared file or folder key (folders without trailing slash). */
  key: string
  name: string
  /** ISO time, or null for links that never expire. */
  expiresAt: string | null
  createdAt: string
  /** Absolute landing-page URL. */
  url: string
  extractCode: string | null
  hasExtractCode: boolean
  isDir: boolean
  /**
   * v2, `GET /api/shares` only: the shared file as `/api/stat` describes it (null when the file is
   * gone). Absent for folders and in the other answers.
   */
  target?: FileStat | null
}

export interface CreateShareRequest {
  key: string
  /** Hours until expiry (fractions allowed); 0, null or absent = never expires. */
  expiresInHours?: number | null
  /** 4–32 characters; empty = no extract code. Longer codes are truncated to 32 (legacy). */
  extractCode?: string | null
}

/** Upper bound for `expiresInHours` (10 years). */
export const SHARE_MAX_EXPIRY_HOURS = 87_600
export const SHARE_CODE_MIN = 4
export const SHARE_CODE_MAX = 32

/**
 * The landing page previews text/plain shares up to this many bytes (larger files are cut and
 * offer the download). Quick paste caps its input at the same byte count, so a paste always
 * previews in full.
 */
export const SHARE_TEXT_PREVIEW_MAX_BYTES = 512 * 1024
