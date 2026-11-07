/**
 * Owner sign-in with web sessions (shared/api/auth.ts).
 */
import type {
  LoginResponse,
  MeResponse,
  RevokeSessionsResponse,
  SessionSummary,
  SessionsResponse,
} from "@shared/api/auth"
import {
  buildSessionCookie,
  clearSessionCookies,
  createSession,
  isOwnerCredentials,
  listSessions,
  requireOwner,
  revokeOtherSessions,
  revokeSession,
  type SessionRecord,
} from "../core/auth"
import { badRequest, HttpError, json, noContent, notFound, unauthorized } from "../core/http"
import { allowRequest, clientIp } from "../core/ratelimit"
import { isRecord, readJson, stringField } from "../core/validate"
import { createRouter } from "../hono"

export const authRoutes = createRouter()

function summarize(record: SessionRecord, currentId: string | null): SessionSummary {
  return {
    id: record.id,
    createdAt: record.createdAt,
    lastSeenAt: record.lastSeenAt,
    expiresAt: record.expiresAt,
    userAgent: record.userAgent,
    current: record.id === currentId,
  }
}

function withCookies(response: Response, cookies: string[]): Response {
  for (const cookie of cookies) response.headers.append("Set-Cookie", cookie)
  return response
}

authRoutes.post("/login", async (c) => {
  if (!(await allowRequest(c.env.AUTH_LIMITER, `login:${clientIp(c.req.raw)}`))) {
    throw new HttpError(429, "rate_limited", "Too many sign-in attempts. Try again in a minute.", {
      headers: { "Retry-After": "60" },
    })
  }
  const body = await readJson(c.req.raw, 16 * 1024)
  if (!isRecord(body)) throw badRequest()
  const username = stringField(body, "username") ?? ""
  const password = stringField(body, "password") ?? ""
  if (!(await isOwnerCredentials(c.env, { username, password }))) {
    throw unauthorized("Invalid username or password", "invalid_credentials")
  }
  const session = await createSession(c.env.BUCKET, c.req.raw)
  const payload: LoginResponse = {
    username: c.env.WEBDAV_USERNAME ?? username,
    session: summarize(session.record, session.record.id),
  }
  return withCookies(json(payload), [buildSessionCookie(new URL(c.req.url), session.value, session.maxAgeSeconds)])
})

authRoutes.post("/logout", async (c) => {
  const principal = c.get("principal")
  if (principal.kind === "owner" && principal.via === "session") {
    await revokeSession(c.env.BUCKET, principal.sessionId)
  }
  return withCookies(noContent(), clearSessionCookies(new URL(c.req.url)))
})

authRoutes.get("/me", (c) => {
  const principal = c.get("principal")
  requireOwner(principal)
  const session = c.get("session")
  const payload: MeResponse = {
    username: c.env.WEBDAV_USERNAME ?? "",
    via: principal.via,
    session: session ? summarize(session, session.id) : null,
  }
  return json(payload)
})

authRoutes.get("/sessions", async (c) => {
  const principal = c.get("principal")
  requireOwner(principal)
  const currentId = principal.via === "session" ? principal.sessionId : null
  const sessions = await listSessions(c.env.BUCKET)
  const payload: SessionsResponse = { sessions: sessions.map((record) => summarize(record, currentId)) }
  return json(payload)
})

authRoutes.delete("/sessions/:id", async (c) => {
  const principal = c.get("principal")
  requireOwner(principal)
  const id = c.req.param("id")
  if (!(await revokeSession(c.env.BUCKET, id))) throw notFound("Session not found")
  const response = noContent()
  if (principal.via === "session" && principal.sessionId === id) {
    return withCookies(response, clearSessionCookies(new URL(c.req.url)))
  }
  return response
})

authRoutes.delete("/sessions", async (c) => {
  const principal = c.get("principal")
  requireOwner(principal)
  const keep = principal.via === "session" ? principal.sessionId : null
  const payload: RevokeSessionsResponse = { revoked: await revokeOtherSessions(c.env.BUCKET, keep) }
  return json(payload)
})
