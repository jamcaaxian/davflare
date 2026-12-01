/**
 * Who is calling. Resolution order (docs/architecture.md §3.3):
 *   session cookie → Basic owner credentials → Basic with a token as the password
 *   → Bearer / X-Api-Key → public.
 * A presented-but-invalid credential resolves to `public` with a `failure` so routes can answer 401
 * with the legacy message instead of treating the caller as anonymous.
 */
import type { FeatureFlags } from "@shared/api/config"
import type { TokenScope } from "@shared/api/tokens"
import type { Env } from "../../env"
import { extractBearerToken, isOwnerCredentials, parseBasicAuth } from "./basic"
import {
  readSessionCookie,
  validateSession,
  type SessionRecord,
} from "./sessions"
import {
  effectiveScopes,
  findToken,
  isTokenExpired,
  type LoadedToken,
} from "./tokens"

export interface OwnerSessionPrincipal {
  kind: "owner"
  via: "session"
  sessionId: string
}

export interface OwnerBasicPrincipal {
  kind: "owner"
  via: "basic"
}

export interface TokenPrincipal {
  kind: "token"
  tokenId: string
  scopes: TokenScope[]
  readOnly: boolean
  /** Key prefix the token is confined to, or null for the whole drive. */
  root: string | null
}

export type AuthFailure =
  /** Basic credentials matched neither the owner nor a token. */
  | "bad_credentials"
  /** A session cookie was sent but is unknown, expired or forged. */
  | "session_invalid"
  | "token_invalid"
  | "token_expired"
  /** A token was presented while the `apiKey` feature flag is off. */
  | "token_disabled"

export interface PublicPrincipal {
  kind: "public"
  failure?: AuthFailure
}

export type OwnerPrincipal = OwnerSessionPrincipal | OwnerBasicPrincipal
export type Principal = OwnerPrincipal | TokenPrincipal | PublicPrincipal

export interface ResolvedAuth {
  principal: Principal
  /** The token record behind a token principal (for last-used bookkeeping). */
  token?: LoadedToken
  /** The session behind a session principal. */
  session?: SessionRecord
  /** The raw cookie value of that session (re-issued unchanged when sliding the expiry). */
  sessionCookieValue?: string
  /** The session should slide its expiry (caller persists it and re-issues the cookie). */
  refreshSession?: boolean
  /** A stale session cookie was sent; the caller should clear it. */
  clearSessionCookie?: boolean
}

async function tokenPrincipal(
  env: Env,
  flags: FeatureFlags,
  rawKey: string
): Promise<ResolvedAuth | { failure: AuthFailure }> {
  if (!flags.apiKey) return { failure: "token_disabled" }
  const token = await findToken(env.BUCKET, rawKey)
  if (!token) return { failure: "token_invalid" }
  if (isTokenExpired(token.record)) return { failure: "token_expired" }
  return {
    principal: {
      kind: "token",
      tokenId: token.record.id,
      scopes: effectiveScopes(token.record),
      readOnly: token.record.readOnly === true,
      root: token.record.root
        ? token.record.root.replace(/^\/+|\/+$/g, "") || null
        : null,
    },
    token,
  }
}

export async function resolvePrincipal(
  request: Request,
  env: Env,
  flags: FeatureFlags
): Promise<ResolvedAuth> {
  let clearSessionCookie = false

  const cookie = readSessionCookie(request)
  if (cookie) {
    const session = await validateSession(env.BUCKET, cookie)
    if (session) {
      return {
        principal: {
          kind: "owner",
          via: "session",
          sessionId: session.record.id,
        },
        session: session.record,
        sessionCookieValue: cookie,
        refreshSession: session.shouldRefresh,
      }
    }
    clearSessionCookie = true
  }

  const authorization = request.headers.get("Authorization")
  const basic = parseBasicAuth(authorization)
  if (basic) {
    if (await isOwnerCredentials(env, basic)) {
      return { principal: { kind: "owner", via: "basic" }, clearSessionCookie }
    }
    // Per-device credentials: a token used as the Basic password (any username).
    if (basic.password) {
      const resolved = await tokenPrincipal(env, flags, basic.password)
      if ("principal" in resolved) return { ...resolved, clearSessionCookie }
      if (resolved.failure !== "token_invalid") {
        return {
          principal: { kind: "public", failure: resolved.failure },
          clearSessionCookie,
        }
      }
    }
    return {
      principal: { kind: "public", failure: "bad_credentials" },
      clearSessionCookie,
    }
  }

  const rawKey = extractBearerToken(request)
  if (rawKey) {
    const resolved = await tokenPrincipal(env, flags, rawKey)
    if ("principal" in resolved) return { ...resolved, clearSessionCookie }
    return {
      principal: { kind: "public", failure: resolved.failure },
      clearSessionCookie,
    }
  }

  return {
    principal: clearSessionCookie
      ? { kind: "public", failure: "session_invalid" }
      : { kind: "public" },
    clearSessionCookie,
  }
}

export function isOwner(principal: Principal): principal is OwnerPrincipal {
  return principal.kind === "owner"
}

export function isSessionOwner(
  principal: Principal
): principal is OwnerSessionPrincipal {
  return principal.kind === "owner" && principal.via === "session"
}
