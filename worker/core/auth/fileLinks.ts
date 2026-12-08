/**
 * Signed file links: a short-lived, read-only URL for one file, for players that stream with
 * native Range requests where neither a cookie nor an Authorization header rides along (the
 * browser extension's drive view, whose `<video>` / PDF frame load another origin).
 *
 *   GET /api/file-link?path=a/b.mp4   (owner)  →  { url: "/webdav/a/b.mp4?exp=…&sig=…", expiresAt }
 *
 * The WebDAV GET/HEAD handler accepts such a URL for that exact key until `exp` and nothing else
 * (no listings, no other method). The signature is an HMAC over (key, exp) with a key derived from
 * the owner credentials, so changing the password revokes every link. `exp` is rounded up to a
 * full hour, so one file keeps one URL for a while and the browser cache can reuse what it loaded.
 */
import { encodeKeyForUrl } from "@shared/paths"
import type { Env } from "../../env"
import { HttpError } from "../http"
import { timingSafeEqualHex, toHex } from "../security"
import { ownerHmacKey } from "./ownerKey"

const PURPOSE = "file-link/v1"
/** A link lives at least this long … */
export const FILE_LINK_MIN_TTL_S = 60 * 60
/** … and never longer than this (anything further out was not signed by `signFileLink`). */
const FILE_LINK_MAX_TTL_S = 2 * FILE_LINK_MIN_TTL_S + 60

const encoder = new TextEncoder()

async function signature(env: Env, key: string, exp: number): Promise<string> {
  const mac = await crypto.subtle.sign(
    "HMAC",
    await ownerHmacKey(env, PURPOSE),
    encoder.encode(`${key}\n${exp}`)
  )
  return toHex(new Uint8Array(mac))
}

/** Expiry (unix seconds) for a link made at `nowMs`: the full hour after `now + 1 h`. */
export function fileLinkExpiry(nowMs: number): number {
  const earliest = Math.floor(nowMs / 1000) + FILE_LINK_MIN_TTL_S
  return Math.ceil(earliest / FILE_LINK_MIN_TTL_S) * FILE_LINK_MIN_TTL_S
}

export async function signFileLink(
  env: Env,
  key: string,
  nowMs = Date.now()
): Promise<{ url: string; expiresAt: string }> {
  const exp = fileLinkExpiry(nowMs)
  const query = new URLSearchParams({
    exp: String(exp),
    sig: await signature(env, key, exp),
  })
  return {
    url: `/webdav/${encodeKeyForUrl(key)}?${query}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  }
}

/** Whether the request URL carries file-link parameters (then they alone decide access). */
export function hasFileLink(url: URL): boolean {
  return url.searchParams.has("sig") || url.searchParams.has("exp")
}

/** Throws 403 unless `url` is a valid, unexpired link for `key`. */
export async function assertFileLink(
  env: Env,
  key: string,
  url: URL,
  nowMs = Date.now()
): Promise<void> {
  const invalid = () =>
    new HttpError(403, "link_invalid", "This link is invalid or has expired")
  const exp = Number(url.searchParams.get("exp"))
  const given = url.searchParams.get("sig") ?? ""
  if (!Number.isSafeInteger(exp) || !/^[0-9a-f]{64}$/i.test(given))
    throw invalid()
  const now = Math.floor(nowMs / 1000)
  if (exp <= now || exp - now > FILE_LINK_MAX_TTL_S) throw invalid()
  if (!timingSafeEqualHex(given, await signature(env, key, exp)))
    throw invalid()
}
