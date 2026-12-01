/**
 * Serving published sites on SITES_HOST (`/{slug}/…`, `/i/{id}` image host) and on custom domains
 * (`/…` mapped to one slug). Port of legacy/functions/_middleware.ts + _sites.ts with:
 *
 * - every site file typed by extension + `nosniff`; generated sites force active types to download
 *   (+ `CSP: sandbox`, edge `no-store`) and the variant is part of the ETag (#146/#170);
 * - Last-Modified merges the manifest time and `policyAt` so rule changes defeat stale 304s (#173);
 * - password gate (Basic, PBKDF2 or legacy SHA-256), rate-limited failures, styled 401/404 pages;
 * - versioned assets (`?v=<etag>`, used by generated albums) of public sites are immutable and kept
 *   in the edge cache under a key that includes the site's cache epoch, so they cost no R2 read on
 *   repeat views and die with the site, a password change or a delete.
 */
import {
  isActiveSiteFile,
  isValidSiteSlug,
  siteMimeType,
} from "@shared/sites/rules"
import { contentDisposition } from "../../core/disposition"
import { loadFeatureFlags } from "../../core/flags"
import { isDirectoryMarker } from "../../core/storage"
import type { Env } from "../../env"
import { renderStatusPage } from "../../pages/sites/pages"
import { serveImageHost } from "../images"
import { loadSiteConfig, siteConfigPolicyAt, type SiteConfig } from "./config"
import {
  isManifestName,
  loadServePolicy,
  siteFileForcesDownload,
  type SiteServePolicy,
} from "./manifest"
import { checkSitePassword } from "./password"
import { sitePrefix } from "./publish-core"

const IMAGE_ID_RE = /^[a-f0-9]{32}$/

export interface ParsedSitePath {
  slug: string
  /** Object key to serve. */
  key: string
  /** No extension and no trailing slash: try `{key}/index.html` (→ 301 with slash). */
  tryIndex: boolean
  /** `/{slug}` without slash: redirect without touching R2. */
  redirectToSlash?: boolean
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

/** Segments decoded one by one, then validated: `%2e%2e` traversal and internal names are refused. */
function pathSegments(pathname: string): string[] | null {
  const parts = pathname
    .replace(/\\/g, "/")
    .split("/")
    .map(decodeSegment)
    .filter(Boolean)
  return parts.some(
    (part) =>
      part === ".." || part.includes("/") || part.includes("_$flaredrive$")
  )
    ? null
    : parts
}

function toSiteKey(
  slug: string,
  rest: string[],
  trailingSlash: boolean
): ParsedSitePath {
  const prefix = sitePrefix(slug)
  if (rest.length === 0)
    return { slug, key: `${prefix}index.html`, tryIndex: false }
  const file = rest.join("/")
  if (trailingSlash)
    return { slug, key: `${prefix}${file}/index.html`, tryIndex: false }
  return {
    slug,
    key: `${prefix}${file}`,
    tryIndex: !rest[rest.length - 1]!.includes("."),
  }
}

/** `/{slug}/…` on SITES_HOST. */
export function parseSitesPath(pathname: string): ParsedSitePath | null {
  const parts = pathSegments(pathname)
  if (!parts || parts.length === 0) return null
  const slug = parts[0]!.toLowerCase()
  if (!isValidSiteSlug(slug)) return null
  const trailingSlash = pathname.endsWith("/")
  if (parts.length === 1 && !trailingSlash)
    return { ...toSiteKey(slug, [], false), redirectToSlash: true }
  return toSiteKey(slug, parts.slice(1), trailingSlash)
}

/** `/…` on a custom domain mapped to `slug`. */
export function parseSitesRootPath(
  pathname: string,
  slug: string
): ParsedSitePath | null {
  const parts = pathSegments(pathname)
  if (!parts || !isValidSiteSlug(slug)) return null
  return toSiteKey(slug, parts, pathname.endsWith("/"))
}

/* ---------------------------------------------------------------------------------------------- */
/* Responses                                                                                      */

function statusPage(
  status: 404 | 401 | 429,
  extra: Record<string, string> = {}
): Response {
  const headers = new Headers({
    "Content-Type": "text/html; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex",
    ...extra,
  })
  return new Response(
    renderStatusPage(status === 404 ? "notFound" : "locked"),
    { status, headers }
  )
}

export const sitesNotFound = () => statusPage(404)

function slashRedirect(requestUrl: string, privateCache: boolean): Response {
  const url = new URL(requestUrl)
  // Absolute Location: `//evil.com`-style paths can never become protocol-relative redirects.
  const headers = new Headers({
    Location: `${url.origin}${url.pathname.replace(/\/+$/, "")}/${url.search}`,
    "Content-Type": "text/plain; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex",
    "Cache-Control": privateCache
      ? "private, max-age=60"
      : "public, max-age=300",
  })
  if (privateCache) headers.set("Vary", "Authorization")
  return new Response(null, { status: 301, headers })
}

export function etagMatches(
  ifNoneMatch: string | null | undefined,
  etag: string | undefined
): boolean {
  if (!ifNoneMatch || !etag) return false
  const strip = (value: string) => value.trim().replace(/^W\//, "")
  const target = strip(etag)
  return ifNoneMatch
    .split(",")
    .some(
      (candidate) => candidate.trim() === "*" || strip(candidate) === target
    )
}

/** The serving rule is part of the validator: same bytes, different headers ⇒ different ETag (#170). */
export function siteVariantEtag(
  etag: string | undefined,
  variant: { download?: boolean; privateCache?: boolean }
): string | undefined {
  if (!etag) return etag
  const suffix = `${variant.download ? "-dl" : ""}${variant.privateCache ? "-p" : ""}`
  if (!suffix) return etag
  const weak = etag.startsWith("W/")
  const raw = weak ? etag.slice(2) : etag
  const inner =
    raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2
      ? raw.slice(1, -1)
      : raw
  return `${weak ? "W/" : ""}"${inner}${suffix}"`
}

interface ServeOptions {
  head: boolean
  privateCache: boolean
  download?: boolean
  ifNoneMatch: string | null
  ifModifiedSince: string | null
  policyUpdatedAt?: Date | null
  configPolicyAt?: Date | null
  /** `?v=` matched the object's etag: immutable. */
  immutable?: boolean
}

function siteResponse(
  object: R2ObjectBody,
  key: string,
  options: ServeOptions
): Response {
  const headers = new Headers()
  headers.set("Content-Type", siteMimeType(key))
  headers.set("X-Content-Type-Options", "nosniff")
  headers.set("X-Robots-Tag", "noindex")
  if (options.download) {
    headers.set(
      "Content-Disposition",
      contentDisposition(key.split("/").pop() ?? "", "attachment")
    )
    headers.set("Content-Security-Policy", "sandbox")
  }
  if (options.immutable && !options.privateCache) {
    headers.set("Cache-Control", "public, max-age=31536000, immutable")
  } else if (options.privateCache) {
    headers.set("Cache-Control", "private, no-cache")
    headers.set("Vary", "Authorization")
  } else {
    headers.set("Cache-Control", "public, no-cache")
  }
  if (isActiveSiteFile(key)) headers.set("CDN-Cache-Control", "no-store")
  const etag = siteVariantEtag(object.httpEtag, {
    download: options.download,
    privateCache: options.privateCache,
  })
  if (etag) headers.set("ETag", etag)
  const times = [
    object.uploaded,
    options.policyUpdatedAt ?? undefined,
    options.configPolicyAt ?? undefined,
  ].filter(
    (value): value is Date =>
      value instanceof Date && Number.isFinite(value.getTime())
  )
  const lastModified = times.length
    ? new Date(Math.max(...times.map((value) => value.getTime())))
    : null
  if (lastModified) headers.set("Last-Modified", lastModified.toUTCString())
  // RFC 9110: If-None-Match wins over If-Modified-Since.
  const notModified = options.ifNoneMatch
    ? etagMatches(options.ifNoneMatch, etag)
    : notModifiedSince(options.ifModifiedSince, lastModified)
  if (notModified) {
    object.body.cancel().catch(() => undefined)
    return new Response(null, { status: 304, headers })
  }
  if (options.head) object.body.cancel().catch(() => undefined)
  return new Response(options.head ? null : object.body, {
    status: 200,
    headers,
  })
}

function notModifiedSince(
  ifModifiedSince: string | null,
  lastModified: Date | null
): boolean {
  if (!ifModifiedSince || !lastModified) return false
  const since = Date.parse(ifModifiedSince)
  return (
    Number.isFinite(since) &&
    Math.floor(lastModified.getTime() / 1000) <= Math.floor(since / 1000)
  )
}

/* ---------------------------------------------------------------------------------------------- */
/* Site serving                                                                                   */

function edgeCacheKey(
  config: SiteConfig,
  key: string,
  version: string
): Request {
  return new Request(
    `https://site-cache.davflare.internal/${config.cacheEpoch}/${encodeURIComponent(key)}?v=${encodeURIComponent(version)}`
  )
}

async function serveSite(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  parsed: ParsedSitePath
): Promise<Response> {
  if (parsed.redirectToSlash) return slashRedirect(request.url, false)
  const head = request.method.toUpperCase() === "HEAD"
  const prefix = sitePrefix(parsed.slug)
  const config = await loadSiteConfig(env.BUCKET, parsed.slug)
  const privateCache = Boolean(config?.passwordHash)
  if (config?.passwordHash) {
    const gate = await checkSitePassword(
      request,
      env,
      parsed.slug,
      config.passwordHash
    )
    if (gate === "limited") return statusPage(429, { "Retry-After": "60" })
    if (gate === "denied") {
      return statusPage(401, {
        "WWW-Authenticate": 'Basic realm="Davflare Site", charset="UTF-8"',
      })
    }
  }
  // Manifests list every generated file; they are internal records (#147).
  if (isManifestName(parsed.key.slice(prefix.length))) return sitesNotFound()

  const url = new URL(request.url)
  const version = url.searchParams.get("v")
  const cache = typeof caches !== "undefined" ? caches.default : null
  const cacheable = Boolean(
    version &&
    !privateCache &&
    config?.cacheEpoch &&
    cache &&
    !isActiveSiteFile(parsed.key)
  )
  if (cacheable && !head) {
    const hit = await cache!.match(edgeCacheKey(config!, parsed.key, version!))
    if (hit) {
      if (
        etagMatches(
          request.headers.get("If-None-Match"),
          hit.headers.get("ETag") ?? undefined
        )
      ) {
        return new Response(null, { status: 304, headers: hit.headers })
      }
      return hit
    }
  }

  const policyState: { current: Promise<SiteServePolicy> | null } = {
    current: null,
  }
  const loadPolicy = () =>
    (policyState.current ??= loadServePolicy(env.BUCKET, prefix))
  const forcesDownload = async (objectKey: string): Promise<boolean> => {
    const rel = objectKey.slice(prefix.length)
    if (!siteFileForcesDownload("dir", rel)) return false // not active / the index: no manifest read
    const current = await loadPolicy()
    return siteFileForcesDownload(current.kind, rel, current.docsPages)
  }
  if (siteFileForcesDownload("dir", parsed.key.slice(prefix.length)))
    void loadPolicy()

  const conditional = {
    head,
    privateCache,
    ifNoneMatch: request.headers.get("If-None-Match"),
    ifModifiedSince: request.headers.get("If-Modified-Since"),
    configPolicyAt: siteConfigPolicyAt(config),
  }

  let object: R2ObjectBody | null = await env.BUCKET.get(parsed.key)
  // Folder markers are directories on the site too, never empty 200 files (#157).
  const folderMarker = isDirectoryMarker(object) || parsed.key.endsWith("/")
  if (folderMarker && object) {
    await object.body.cancel()
    object = null
  }
  if (
    !object &&
    (parsed.tryIndex || folderMarker) &&
    !parsed.key.endsWith("/")
  ) {
    if (await env.BUCKET.head(`${parsed.key}/index.html`))
      return slashRedirect(request.url, privateCache)
  }
  if (!object) {
    if (config?.spa) {
      const spa = await env.BUCKET.get(`${prefix}index.html`)
      return spa
        ? siteResponse(spa, `${prefix}index.html`, conditional)
        : sitesNotFound()
    }
    const custom = await env.BUCKET.get(`${prefix}404.html`)
    // A 404.html only counts on plain static sites; on generated ones it is a user file (#146/#147).
    if (custom) {
      if (!(await loadPolicy()).kind) {
        const headers = new Headers({
          "Content-Type": "text/html; charset=utf-8",
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex",
        })
        if (head) await custom.body.cancel()
        return new Response(head ? null : custom.body, { status: 404, headers })
      }
      await custom.body.cancel()
    }
    return sitesNotFound()
  }

  const download = await forcesDownload(parsed.key)
  const immutable = Boolean(version && version === object.etag)
  const response = siteResponse(object, parsed.key, {
    ...conditional,
    download,
    immutable,
    policyUpdatedAt: policyState.current
      ? (await policyState.current).updatedAt
      : null,
  })
  if (cacheable && immutable && response.status === 200 && !head) {
    ctx.waitUntil(
      cache!.put(edgeCacheKey(config!, parsed.key, version!), response.clone())
    )
  }
  return response
}

/** Every request whose Host is SITES_HOST (GET/HEAD only). */
export async function handleSitesHostRequest(
  request: Request,
  env: Env,
  ctx: ExecutionContext
): Promise<Response> {
  const method = request.method.toUpperCase()
  if (method !== "GET" && method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: {
        Allow: "GET, HEAD",
        "Content-Type": "text/plain; charset=utf-8",
      },
    })
  }
  const url = new URL(request.url)
  const flags = await loadFeatureFlags(env.BUCKET)
  const parts = url.pathname.split("/").filter(Boolean)
  // /i/{id} first: the image host has its own switch, independent of sites.
  if (parts.length === 2 && parts[0] === "i" && IMAGE_ID_RE.test(parts[1]!)) {
    return flags.imageHost
      ? serveImageHost(request, env, parts[1]!)
      : sitesNotFound()
  }
  if (!flags.sites) return sitesNotFound()
  const parsed = parseSitesPath(url.pathname)
  return parsed ? serveSite(request, env, ctx, parsed) : sitesNotFound()
}

/** A custom domain mapped to `slug` (lookup done by worker/index.ts). */
export async function handleCustomSiteRequest(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  slug: string
): Promise<Response> {
  if (!(await loadFeatureFlags(env.BUCKET)).sites) return sitesNotFound()
  const parsed = parseSitesRootPath(new URL(request.url).pathname, slug)
  return parsed ? serveSite(request, env, ctx, parsed) : sitesNotFound()
}
