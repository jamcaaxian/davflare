/**
 * Shares service: share records, validation, and the extract-code gate.
 * Consumers: /api/shares and /share/{token} (worker/routes/shares.ts), MCP share_* tools (wave 3).
 *
 * Records (legacy, unchanged): `_$flaredrive$/shares/{token}.json`
 *   { key, name, isDir, expiresAt, createdAt, extractCode? }
 * Shares reference a key, not a snapshot: renaming the target breaks the link (legacy semantics).
 *
 * Extract-code gate:
 * - Explicit guesses (`?code=` and the form POST) pass the AUTH_LIMITER *before* the comparison,
 *   keyed by token + client IP, so a correct guess cannot slip through a throttled attacker.
 * - After a correct code the browser gets a Path-scoped HttpOnly cookie. Its value is an HMAC over
 *   (token, code) with a server-side secret derived from the owner credentials, so the cookie
 *   cannot be forged from a guessed code (the legacy `sha256(code)` cookie could). Legacy cookies
 *   are simply ignored: the visitor enters the code once more.
 */
import { SHARE_CODE_COOKIE, R2_KEYS } from "@shared/constants"
import {
  SHARE_CODE_MAX,
  SHARE_CODE_MIN,
  SHARE_MAX_EXPIRY_HOURS,
  type ShareSummary,
} from "@shared/api/shares"
import { basename, isInternalKey } from "@shared/paths"
import { badRequest, notFound } from "../../core/http"
import { allowRequest, clientIp } from "../../core/ratelimit"
import { safeEqual, timingSafeEqualHex, toHex } from "../../core/security"
import { readCookie } from "../../core/auth/sessions"
import { DEFAULT_CONCURRENCY, mapLimit } from "../../core/concurrency"
import { isDirectoryMarker, Storage } from "../../core/storage"
import type { Env } from "../../env"
import { fileStat } from "../files/browse"

export interface ShareRecord {
  key: string
  name?: string
  isDir?: boolean
  expiresAt?: string | null
  createdAt?: string | null
  extractCode?: string
}

/** Legacy tokens are 32 hex chars (or an older base36 fallback); never a path. */
const TOKEN_RE = /^[A-Za-z0-9_-]{8,64}$/

export function isShareToken(token: unknown): token is string {
  return typeof token === "string" && TOKEN_RE.test(token)
}

export function shareRecordKey(token: string): string {
  return `${R2_KEYS.shares}${token}.json`
}

export function newShareToken(): string {
  return crypto.randomUUID().replaceAll("-", "")
}

function parseRecord(raw: unknown): ShareRecord | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const data = raw as Record<string, unknown>
  if (typeof data.key !== "string" || !data.key) return null
  // Defensive: never serve internal metadata, even from a hand-edited record.
  if (isInternalKey(data.key)) return null
  return {
    key: data.key,
    name: typeof data.name === "string" ? data.name : undefined,
    isDir: data.isDir === true,
    expiresAt: typeof data.expiresAt === "string" ? data.expiresAt : null,
    createdAt: typeof data.createdAt === "string" ? data.createdAt : null,
    extractCode:
      typeof data.extractCode === "string" ? data.extractCode : undefined,
  }
}

export async function loadShare(
  bucket: R2Bucket,
  token: string
): Promise<ShareRecord | null> {
  if (!isShareToken(token)) return null
  const object = await bucket.get(shareRecordKey(token))
  if (object === null) return null
  try {
    return parseRecord(await object.json())
  } catch {
    return null
  }
}

export function isShareExpired(
  record: Pick<ShareRecord, "expiresAt">,
  now = Date.now()
): boolean {
  if (!record.expiresAt) return false
  const at = Date.parse(record.expiresAt)
  return Number.isFinite(at) && at <= now
}

export function requiredCode(record: Pick<ShareRecord, "extractCode">): string {
  return (record.extractCode ?? "").trim()
}

export function shareName(record: ShareRecord): string {
  return record.name || basename(record.key) || "download"
}

export function shareUrl(origin: string, token: string): string {
  return `${origin}/share/${token}`
}

export function toShareSummary(
  token: string,
  record: ShareRecord,
  origin: string
): ShareSummary {
  const code = requiredCode(record)
  return {
    token,
    key: record.key,
    name: shareName(record),
    expiresAt: record.expiresAt ?? null,
    createdAt: record.createdAt ?? "",
    url: shareUrl(origin, token),
    extractCode: code || null,
    hasExtractCode: Boolean(code),
    isDir: record.isDir === true,
  }
}

/** Every share, newest first. Broken records are skipped (one bad file must not 500 the list). */
export async function listShares(
  bucket: R2Bucket,
  origin: string
): Promise<ShareSummary[]> {
  const tokens: string[] = []
  let cursor: string | undefined
  do {
    const listing = await bucket.list({ prefix: R2_KEYS.shares, cursor })
    for (const object of listing.objects) {
      const token = object.key
        .slice(R2_KEYS.shares.length)
        .replace(/\.json$/, "")
      if (object.key.endsWith(".json") && isShareToken(token))
        tokens.push(token)
    }
    cursor = listing.truncated ? listing.cursor : undefined
  } while (cursor)
  const records = await mapLimit(tokens, DEFAULT_CONCURRENCY, (token) =>
    loadShare(bucket, token)
  )
  const shares = tokens.flatMap((token, index) => {
    const record = records[index]
    return record ? [toShareSummary(token, record, origin)] : []
  })
  shares.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return shares
}

/**
 * File shares with their `target` (what `/api/stat` would say; null once the file is gone), looked up
 * here in parallel so the shares page needs no request per card. Folders are returned unchanged.
 */
export async function withShareTargets(
  bucket: R2Bucket,
  shares: ShareSummary[]
): Promise<ShareSummary[]> {
  return mapLimit(shares, DEFAULT_CONCURRENCY, async (share) => {
    if (share.isDir) return share
    const object = await bucket.head(share.key)
    const target =
      object && !isDirectoryMarker(object) ? fileStat(share.key, object) : null
    return { ...share, target }
  })
}

/**
 * `expiresInHours`: 0 / null / absent / "" ⇒ never (legacy). Fractions are allowed (the API suite
 * uses 0.00001). v2 rejects NaN, negatives and values over SHARE_MAX_EXPIRY_HOURS — legacy turned
 * NaN into a permanent link, negatives into an expired one and huge values into a 500.
 */
export function parseExpiresAt(raw: unknown, now = Date.now()): string | null {
  if (raw === undefined || raw === null || raw === "" || raw === 0) return null
  const hours =
    typeof raw === "number"
      ? raw
      : typeof raw === "string"
        ? Number(raw.trim())
        : NaN
  if (!Number.isFinite(hours) || hours < 0 || hours > SHARE_MAX_EXPIRY_HOURS) {
    throw badRequest("有效期不合法", "invalid_expiry")
  }
  if (hours === 0) return null
  return new Date(now + hours * 60 * 60 * 1000).toISOString()
}

/** Legacy: trimmed, cut to 32 characters, and at least 4 when present. */
export function parseExtractCode(raw: unknown): string {
  const code = String(raw ?? "")
    .trim()
    .slice(0, SHARE_CODE_MAX)
  if (code && code.length < SHARE_CODE_MIN)
    throw badRequest("提取码需为 4–32 位", "invalid_code")
  return code
}

export async function createShare(
  bucket: R2Bucket,
  input: {
    key: string
    isDir: boolean
    expiresAt: string | null
    extractCode: string
  },
  origin: string
): Promise<ShareSummary> {
  const token = newShareToken()
  const record: ShareRecord = {
    key: input.key,
    name: basename(input.key),
    isDir: input.isDir,
    expiresAt: input.expiresAt,
    createdAt: new Date().toISOString(),
    ...(input.extractCode ? { extractCode: input.extractCode } : {}),
  }
  await bucket.put(shareRecordKey(token), JSON.stringify(record), {
    httpMetadata: { contentType: "application/json" },
  })
  return toShareSummary(token, record, origin)
}

/**
 * `POST /api/shares` (and MCP `share_create`) for a normalised key: 400 for a bad expiry or code,
 * 404 "File not found" when nothing exists at the key. Folders share like files.
 */
export async function createShareForKey(
  env: Env,
  input: { key: string; expiresInHours?: unknown; extractCode?: unknown },
  origin: string
): Promise<ShareSummary> {
  const expiresAt = parseExpiresAt(input.expiresInHours)
  const extractCode = parseExtractCode(input.extractCode)
  const stat = await new Storage(env.BUCKET).stat(input.key)
  if (!stat) throw notFound("File not found")
  return createShare(
    env.BUCKET,
    { key: input.key, isDir: stat.kind === "dir", expiresAt, extractCode },
    origin
  )
}

export async function revokeShare(
  bucket: R2Bucket,
  token: string
): Promise<void> {
  if (!isShareToken(token)) return
  await bucket.delete(shareRecordKey(token))
}

/* ------------------------------------------------------------------------------------------ */
/* Extract-code gate                                                                           */

const encoder = new TextEncoder()
// Cache the imported key, never the pending import: a promise created by one request cannot
// settle in another (and is dropped if its request ends first), see core/cache.ts.
const keyCache = new Map<string, CryptoKey>()

/** HMAC key derived from the owner credentials (a server-only secret every deploy already has). */
async function cookieKey(env: Env): Promise<CryptoKey> {
  const material = `davflare/share-cookie/v2\n${env.WEBDAV_USERNAME ?? ""}\n${env.WEBDAV_PASSWORD ?? ""}`
  const cached = keyCache.get(material)
  if (cached) return cached
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(material),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  )
  keyCache.clear()
  keyCache.set(material, key)
  return key
}

export async function shareCookieValue(
  env: Env,
  token: string,
  code: string
): Promise<string> {
  const signature = await crypto.subtle.sign(
    "HMAC",
    await cookieKey(env),
    encoder.encode(`${token}\n${code}`)
  )
  return `v2.${toHex(new Uint8Array(signature))}`
}

export function shareCookiePath(token: string): string {
  return `/share/${encodeURIComponent(token)}`
}

export async function buildShareCookie(
  env: Env,
  url: URL,
  token: string,
  code: string
): Promise<string> {
  const secure = url.protocol === "https:" ? "; Secure" : ""
  const value = await shareCookieValue(env, token, code)
  return `${SHARE_CODE_COOKIE}=${value}; Path=${shareCookiePath(token)}; HttpOnly; SameSite=Lax${secure}`
}

export type ShareGate =
  | {
      ok: true
      /** A correct `?code=` was presented (the caller sets the cookie). */ codeFromQuery: boolean
    }
  | { ok: false; status: 200 | 403 | 429 }

/**
 * Decide whether the request may see the share. `status` is what the extract-code form answers:
 * 200 (no attempt yet), 403 (wrong code), 429 (guessing too fast).
 */
export async function checkShareAccess(
  env: Env,
  request: Request,
  token: string,
  record: ShareRecord
): Promise<ShareGate> {
  const required = requiredCode(record)
  if (!required) return { ok: true, codeFromQuery: false }

  const cookie = readCookie(request, SHARE_CODE_COOKIE)
  if (cookie && cookie.startsWith("v2.")) {
    const expected = await shareCookieValue(env, token, required)
    if (timingSafeEqualHex(cookie, expected))
      return { ok: true, codeFromQuery: false }
  }

  const provided = new URL(request.url).searchParams.get("code")
  if (provided) {
    const verdict = await verifyCodeAttempt(
      env,
      request,
      token,
      required,
      provided
    )
    if (verdict === "ok") return { ok: true, codeFromQuery: true }
    return { ok: false, status: verdict === "limited" ? 429 : 403 }
  }
  // A stale or legacy-format cookie is not an attempt: show the form without an error.
  return { ok: false, status: 200 }
}

/** Rate-limit first, compare second (constant time). */
export async function verifyCodeAttempt(
  env: Env,
  request: Request,
  token: string,
  required: string,
  provided: string
): Promise<"ok" | "wrong" | "limited"> {
  if (
    !(await allowRequest(
      env.AUTH_LIMITER,
      `share-code:${token}:${clientIp(request)}`
    ))
  )
    return "limited"
  return (await safeEqual(provided.trim(), required)) ? "ok" : "wrong"
}
