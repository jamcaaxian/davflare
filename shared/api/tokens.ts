/**
 * Access tokens (`/api/keys`, legacy contract + additive fields). Records live at
 * `_$flaredrive$/apikeys/{id}.json`; only the SHA-256 of the raw key is stored.
 *
 * GET    /api/keys          owner → 200 TokenSummary[] (newest first)   | 401 (tokens get 401)
 * POST   /api/keys          owner, CreateTokenRequest → 200 CreateTokenResponse
 *                            | 400 "Bad Request" | "请填写密钥名称" | "自定义密钥需为 8–256 位且不含空白"
 * DELETE /api/keys?id=      owner → 204 | 400 "Bad Request"
 *
 * Scopes: absent on a stored record ⇒ legacy key ⇒ ["api", "mcp"]. A token with "webdav" can be
 * used as the WebDAV password (any username) — per-device credentials.
 */

export type TokenScope = "api" | "mcp" | "webdav"
export type TokenKind = "api" | "device"

export const TOKEN_SCOPES: readonly TokenScope[] = ["api", "mcp", "webdav"]
export const LEGACY_TOKEN_SCOPES: readonly TokenScope[] = ["api", "mcp"]

export interface TokenSummary {
  id: string
  name: string
  /** First 8 characters of the raw key, for recognition. */
  prefix: string
  createdAt: string
  expiresAt: string | null
  createdBy: string | null
  lastUsedAt: string | null
  /** v2 additions (always present in responses; defaults for legacy records). */
  scopes: TokenScope[]
  readOnly: boolean
  /** Key prefix the token is confined to (no leading/trailing slash) or null for the whole drive. */
  root: string | null
  kind: TokenKind
}

export interface CreateTokenRequest {
  name: string
  /** > 0 ⇒ expires after that many hours; otherwise never. */
  expiresInHours?: number | null
  /** Optional custom raw key (8–256 chars, no whitespace). Generated as `fd_` + 64 hex otherwise. */
  key?: string
  scopes?: TokenScope[]
  readOnly?: boolean
  root?: string | null
  kind?: TokenKind
}

export interface CreateTokenResponse extends TokenSummary {
  /** The raw key. Shown exactly once. */
  key: string
}
