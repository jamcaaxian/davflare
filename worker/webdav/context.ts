/**
 * Shared WebDAV request context, constants and small response helpers.
 */
import type { Principal } from "../core/auth"
import { HttpError } from "../core/http"
import { encodeKeyForUrl, keyFromUrlPath } from "../core/paths"
import type { Storage } from "../core/storage"
import type { Env } from "../env"

export const DAV_MOUNT = "/webdav"
export const DAV_CLASS = "1, 2"
export const SUPPORTED_METHODS = [
  "OPTIONS",
  "PROPFIND",
  "PROPPATCH",
  "MKCOL",
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "DELETE",
  "COPY",
  "MOVE",
  "LOCK",
  "UNLOCK",
] as const

/** Methods a read-only principal (public read, read-only token) may use. OPTIONS never needs auth. */
export const READ_METHODS: ReadonlySet<string> = new Set([
  "GET",
  "HEAD",
  "PROPFIND",
  "OPTIONS",
])

/** Realm kept from the legacy server so clients do not re-prompt for saved credentials. */
export const BASIC_REALM = 'Basic realm="WebDAV"'

/** Single-request body ceiling (Cloudflare zone limit); larger files need multipart. */
export const PUT_MAX_BYTES = 100 * 1024 * 1024

/** PROPFIND `Depth: infinity` answers at most this many resources (RFC 4918 propfind-finite-depth). */
export const PROPFIND_INFINITY_LIMIT = 10_000

export interface DavContext {
  request: Request
  env: Env
  url: URL
  /** Raw object key of the Request-URI (`""` = the root collection). */
  key: string
  /** The Request-URI path ended with `/`. */
  trailingSlash: boolean
  principal: Principal
  storage: Storage
}

/** `/webdav/` + per-segment percent-encoding, with a trailing slash for collections. */
export function resourceHref(key: string, isCollection: boolean): string {
  if (key === "") return `${DAV_MOUNT}/`
  return `${DAV_MOUNT}/${encodeKeyForUrl(key)}${isCollection ? "/" : ""}`
}

/** `/webdav/…` path → raw key, or null when the path is not under the mount or has `..` segments. */
export function keyFromDavPath(
  pathname: string
): { key: string; trailingSlash: boolean } | null {
  const parsed = keyFromUrlPath(pathname, DAV_MOUNT)
  if (!parsed) return null
  if (
    parsed.key.split("/").some((segment) => segment === "." || segment === "..")
  )
    return null
  return parsed
}

/**
 * Destination header → key. It must point at this server (same origin) under `/webdav`.
 * Returns null for anything else (legacy answered 400).
 */
export function parseDestination(
  header: string,
  requestUrl: URL
): string | null {
  try {
    const destination = new URL(header, requestUrl)
    if (destination.origin !== requestUrl.origin) return null
    return keyFromDavPath(destination.pathname)?.key ?? null
  } catch {
    return null
  }
}

export function createdResponse(
  key: string,
  isCollection: boolean,
  headers?: HeadersInit
): Response {
  const h = new Headers(headers)
  h.set("Location", resourceHref(key, isCollection))
  return new Response("", { status: 201, headers: h })
}

export function xmlResponse(
  body: string,
  status: number,
  headers?: HeadersInit
): Response {
  const h = new Headers(headers)
  h.set("Content-Type", "application/xml; charset=utf-8")
  return new Response(body, { status, headers: h })
}

export function methodNotAllowed(): HttpError {
  return new HttpError(405, "method_not_allowed", "Method Not Allowed", {
    headers: { Allow: SUPPORTED_METHODS.join(", "), DAV: DAV_CLASS },
  })
}

/** Legacy plain-text status bodies ("Not Found", "Conflict", …). */
export function davError(
  status: number,
  message: string,
  headers?: HeadersInit
): HttpError {
  return new HttpError(status, `webdav_${status}`, message, { headers })
}

export function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;")
}
