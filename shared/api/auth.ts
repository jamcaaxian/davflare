/**
 * Owner sign-in (web sessions). New in v2.
 *
 * POST   /api/auth/login            LoginRequest → 200 LoginResponse + Set-Cookie | 401 | 429
 *                                   | 403 `not_configured` (WEBDAV_USERNAME/PASSWORD unset)
 * POST   /api/auth/logout           → 204 (clears the cookie, deletes the session record)
 * GET    /api/auth/me               → 200 MeResponse | 401 (owner principals only)
 * GET    /api/auth/sessions         → 200 SessionsResponse (owner only)
 * DELETE /api/auth/sessions/:id     → 204 | 404
 * DELETE /api/auth/sessions         → 200 { revoked: number }  (all sessions except the current)
 *
 * Cookie `__Host-df_session` (HTTPS) / `df_session` (HTTP), HttpOnly, SameSite=Lax, Path=/,
 * 30-day sliding expiry. Cookie-authenticated unsafe requests must send a same-origin `Origin`.
 */

export interface LoginRequest {
  username: string
  password: string
}

export interface SessionSummary {
  id: string
  createdAt: string
  lastSeenAt: string
  expiresAt: string
  userAgent: string | null
  /** Client IP at sign-in (CF-Connecting-IP), when known. */
  ip: string | null
  /** True for the session that made this request. */
  current: boolean
}

export interface LoginResponse {
  username: string
  session: SessionSummary
}

export interface MeResponse {
  username: string
  /** How this request was authenticated. */
  via: "session" | "basic"
  /** Present for session principals. */
  session: SessionSummary | null
}

export interface SessionsResponse {
  sessions: SessionSummary[]
}

export interface RevokeSessionsResponse {
  revoked: number
}
