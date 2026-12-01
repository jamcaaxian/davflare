/**
 * Authorisation guards. They throw HttpError with the legacy status codes and messages:
 * anonymous → 401, a token without the needed scope → 403, read-only token writing → 403,
 * token outside its root → 403. Owners pass every guard.
 */
import type { TokenScope } from "@shared/api/tokens"
import { isWithinRoot } from "@shared/paths"
import { HttpError, unauthorized } from "../http"
import type {
  AuthFailure,
  OwnerPrincipal,
  Principal,
  TokenPrincipal,
} from "./principal"

/** Legacy 401 bodies for the Open API (legacy/functions/api/_apikey.ts authorizeApiKey). */
const API_FAILURE_MESSAGES: Record<AuthFailure | "missing", string> = {
  missing: "缺少 API 密钥",
  token_invalid: "无效的 API 密钥",
  token_expired: "API 密钥已过期",
  token_disabled: "API 密钥已关闭",
  bad_credentials: "Unauthorized",
  session_invalid: "Unauthorized",
}

/** The 401 an anonymous caller gets on an Open API route. */
export function apiUnauthorized(principal: Principal): HttpError {
  const failure = principal.kind === "public" ? principal.failure : undefined
  return unauthorized(API_FAILURE_MESSAGES[failure ?? "missing"])
}

/**
 * Owner only (session or Basic). Tokens get `tokenStatus` (401 by default, matching legacy
 * `/api/keys`; `/api/config` PATCH uses 403).
 */
export function requireOwner(
  principal: Principal,
  options: { tokenStatus?: 401 | 403; tokenMessage?: string } = {}
): asserts principal is OwnerPrincipal {
  if (principal.kind === "owner") return
  if (principal.kind === "token") {
    const status = options.tokenStatus ?? 401
    throw new HttpError(
      status,
      status === 403 ? "forbidden" : "unauthorized",
      options.tokenMessage ?? "Unauthorized"
    )
  }
  throw unauthorized("Unauthorized")
}

/** Owner, or a token carrying `scope`. */
export function requireScope(
  principal: Principal,
  scope: TokenScope
): asserts principal is OwnerPrincipal | TokenPrincipal {
  if (principal.kind === "owner") return
  if (principal.kind === "token") {
    if (principal.scopes.includes(scope)) return
    throw new HttpError(
      403,
      "forbidden",
      `This token is not allowed to use ${scope}`
    )
  }
  throw apiUnauthorized(principal)
}

/** Read-only tokens cannot change anything. */
export function requireWritable(principal: Principal): void {
  if (principal.kind === "token" && principal.readOnly) {
    throw new HttpError(403, "read_only", "This token is read-only")
  }
}

export function principalRoot(principal: Principal): string | null {
  return principal.kind === "token" ? principal.root : null
}

/** Tokens with a root may only touch keys inside it. */
export function assertWithinRoot(principal: Principal, key: string): void {
  const root = principalRoot(principal)
  if (root && !isWithinRoot(key, root)) {
    throw new HttpError(
      403,
      "outside_root",
      "This token is limited to another folder"
    )
  }
}

/** True when `key` is visible to the principal (for filtering listings that span roots). */
export function canSee(principal: Principal, key: string): boolean {
  const root = principalRoot(principal)
  return !root || isWithinRoot(key, root) || isWithinRoot(root, key)
}
