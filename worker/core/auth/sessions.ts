/**
 * Web sessions: an HttpOnly cookie `{sid}.{secret}` backed by `_$flaredrive$/sessions/{sid}.json`
 * (only the SHA-256 of the secret is stored). 30-day sliding expiry, refreshed at most daily.
 * Validation is cached per isolate for 60 s, so a revoked session may linger that long in other
 * isolates; the revoking isolate forgets it immediately.
 */
import {
  R2_KEYS,
  SESSION_COOKIE_INSECURE,
  SESSION_COOKIE_SECURE,
} from "@shared/constants"
import { TtlCache } from "../cache"
import { DEFAULT_CONCURRENCY, mapLimit } from "../concurrency"
import { clientIp } from "../ratelimit"
import {
  randomHex,
  randomToken,
  sha256Hex,
  timingSafeEqualHex,
} from "../security"

export interface SessionRecord {
  id: string
  secretHash: string
  createdAt: string
  lastSeenAt: string
  expiresAt: string
  userAgent: string | null
  ip: string | null
}

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000
const REFRESH_AFTER_MS = 24 * 60 * 60 * 1000
const SID_RE = /^[a-f0-9]{32}$/

const sessionCache = new TtlCache<string, SessionRecord | null>(60_000, 2_000)

function recordKey(id: string): string {
  return `${R2_KEYS.sessions}${id}.json`
}

function isSecure(url: URL): boolean {
  return url.protocol === "https:"
}

export function sessionCookieName(url: URL): string {
  return isSecure(url) ? SESSION_COOKIE_SECURE : SESSION_COOKIE_INSECURE
}

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie")
  if (!header) return null
  for (const part of header.split(";")) {
    const eq = part.indexOf("=")
    if (eq < 0) continue
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim()
  }
  return null
}

/** The session cookie value, whichever name the browser sent. */
export function readSessionCookie(request: Request): string | null {
  return (
    readCookie(request, SESSION_COOKIE_SECURE) ??
    readCookie(request, SESSION_COOKIE_INSECURE)
  )
}

export function buildSessionCookie(
  url: URL,
  value: string,
  maxAgeSeconds: number
): string {
  const secure = isSecure(url)
  return [
    `${secure ? SESSION_COOKIE_SECURE : SESSION_COOKIE_INSECURE}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
    ...(secure ? ["Secure"] : []),
  ].join("; ")
}

/** Expire both cookie names (the browser ignores the one it never stored). */
export function clearSessionCookies(url: URL): string[] {
  const cookies = [
    `${SESSION_COOKIE_INSECURE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
  ]
  if (isSecure(url))
    cookies.push(
      `${SESSION_COOKIE_SECURE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure`
    )
  return cookies
}

export async function createSession(
  bucket: R2Bucket,
  request: Request
): Promise<{ record: SessionRecord; value: string; maxAgeSeconds: number }> {
  const id = randomHex(16)
  const secret = randomToken(32)
  const now = Date.now()
  const record: SessionRecord = {
    id,
    secretHash: await sha256Hex(secret),
    createdAt: new Date(now).toISOString(),
    lastSeenAt: new Date(now).toISOString(),
    expiresAt: new Date(now + SESSION_TTL_MS).toISOString(),
    userAgent: request.headers.get("User-Agent")?.slice(0, 300) ?? null,
    ip: clientIp(request) === "unknown" ? null : clientIp(request),
  }
  await bucket.put(recordKey(id), JSON.stringify(record), {
    httpMetadata: { contentType: "application/json" },
  })
  sessionCache.set(id, record)
  return {
    record,
    value: `${id}.${secret}`,
    maxAgeSeconds: SESSION_TTL_MS / 1000,
  }
}

async function loadRecord(
  bucket: R2Bucket,
  id: string
): Promise<SessionRecord | null> {
  return sessionCache.getOrLoad(id, async () => {
    const object = await bucket.get(recordKey(id))
    if (object === null) return null
    try {
      return (await object.json()) as SessionRecord
    } catch {
      return null
    }
  })
}

function isExpired(record: SessionRecord, now = Date.now()): boolean {
  const expires = Date.parse(record.expiresAt)
  return !Number.isFinite(expires) || expires <= now
}

/** Validate a cookie value. `shouldRefresh` asks the caller to extend the sliding expiry. */
export async function validateSession(
  bucket: R2Bucket,
  cookieValue: string
): Promise<{ record: SessionRecord; shouldRefresh: boolean } | null> {
  const dot = cookieValue.indexOf(".")
  if (dot < 0) return null
  const id = cookieValue.slice(0, dot)
  const secret = cookieValue.slice(dot + 1)
  if (!SID_RE.test(id) || secret.length < 20) return null
  const record = await loadRecord(bucket, id)
  if (!record) return null
  if (!timingSafeEqualHex(record.secretHash, await sha256Hex(secret)))
    return null
  const now = Date.now()
  if (isExpired(record, now)) return null
  const lastSeen = Date.parse(record.lastSeenAt)
  return {
    record,
    shouldRefresh:
      !Number.isFinite(lastSeen) || now - lastSeen > REFRESH_AFTER_MS,
  }
}

/** Slide the expiry forward and persist it. */
export async function refreshSession(
  bucket: R2Bucket,
  record: SessionRecord
): Promise<SessionRecord> {
  const now = Date.now()
  const next: SessionRecord = {
    ...record,
    lastSeenAt: new Date(now).toISOString(),
    expiresAt: new Date(now + SESSION_TTL_MS).toISOString(),
  }
  sessionCache.set(record.id, next)
  await bucket.put(recordKey(record.id), JSON.stringify(next), {
    httpMetadata: { contentType: "application/json" },
  })
  return next
}

export async function revokeSession(
  bucket: R2Bucket,
  id: string
): Promise<boolean> {
  if (!SID_RE.test(id)) return false
  const existed = (await bucket.head(recordKey(id))) !== null
  await bucket.delete(recordKey(id))
  sessionCache.set(id, null)
  return existed
}

/** Live sessions, most recently seen first. Expired records are skipped (the cron purges them). */
export async function listSessions(bucket: R2Bucket): Promise<SessionRecord[]> {
  const keys: string[] = []
  let cursor: string | undefined
  do {
    const listing = await bucket.list({ prefix: R2_KEYS.sessions, cursor })
    for (const object of listing.objects)
      if (object.key.endsWith(".json")) keys.push(object.key)
    cursor = listing.truncated ? listing.cursor : undefined
  } while (cursor)
  const records = await mapLimit(keys, DEFAULT_CONCURRENCY, async (key) => {
    const object = await bucket.get(key)
    if (!object) return null
    try {
      return (await object.json()) as SessionRecord
    } catch {
      return null
    }
  })
  const now = Date.now()
  return records
    .filter(
      (record): record is SessionRecord =>
        record !== null && !isExpired(record, now)
    )
    .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt))
}

export async function revokeOtherSessions(
  bucket: R2Bucket,
  keepId: string | null
): Promise<number> {
  const sessions = await listSessions(bucket)
  const doomed = sessions.filter((session) => session.id !== keepId)
  await mapLimit(doomed, DEFAULT_CONCURRENCY, (session) =>
    revokeSession(bucket, session.id)
  )
  return doomed.length
}

/** Cron: delete expired session records. */
export async function purgeExpiredSessions(bucket: R2Bucket): Promise<number> {
  const keys: string[] = []
  let cursor: string | undefined
  do {
    const listing = await bucket.list({ prefix: R2_KEYS.sessions, cursor })
    for (const object of listing.objects) keys.push(object.key)
    cursor = listing.truncated ? listing.cursor : undefined
  } while (cursor)
  const now = Date.now()
  let purged = 0
  await mapLimit(keys, DEFAULT_CONCURRENCY, async (key) => {
    const object = await bucket.get(key)
    if (!object) return
    const record = await object.json<SessionRecord>().catch(() => null)
    if (record === null || isExpired(record, now)) {
      await bucket.delete(key)
      purged++
    }
  })
  return purged
}
