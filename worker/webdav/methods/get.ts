/**
 * GET / HEAD: files (Range, conditional requests, safe Content-Type), `301` for a collection
 * without trailing slash, and a zero-JS HTML listing for `…/folder/`.
 */
import { canSee } from "../../core/auth"
import {
  applyStoredContentHardening,
  withUtf8Charset,
} from "../../core/contentType"
import { isDirectoryMarker, logicalMtime } from "../../core/storage"
import { davError, resourceHref, type DavContext } from "../context"
import { listingLang, renderListingPage, type ListingEntry } from "../listing"
import { isV1ThumbnailKey } from "./shared"

const CONDITIONAL_HEADERS = [
  "If-Match",
  "If-None-Match",
  "If-Modified-Since",
  "If-Unmodified-Since",
] as const

function quotedEtag(object: R2Object): string {
  const etag = object.httpEtag || object.etag
  return etag.startsWith('"') ? etag : `"${etag}"`
}

function etagList(header: string): string[] {
  return header
    .split(",")
    .map((value) => value.trim().replace(/^W\//, ""))
    .filter(Boolean)
}

function parseHttpDate(raw: string | null): number | null {
  if (!raw) return null
  const time = Date.parse(raw)
  return Number.isNaN(time) ? null : Math.floor(time / 1000)
}

function seconds(date: Date): number {
  return Math.floor(date.getTime() / 1000)
}

/**
 * RFC 9110 §13.2.2 evaluation order: If-Match → If-Unmodified-Since → If-None-Match →
 * If-Modified-Since. Returns the status to answer with (412/304) or null to continue.
 */
function evaluateConditions(
  request: Request,
  object: R2Object
): 304 | 412 | null {
  const etag = quotedEtag(object)
  const ifMatch = request.headers.get("If-Match")
  if (ifMatch !== null) {
    const candidates = etagList(ifMatch)
    if (
      !candidates.includes("*") &&
      !candidates.includes(etag) &&
      !candidates.includes(object.etag)
    )
      return 412
  } else {
    const since = parseHttpDate(request.headers.get("If-Unmodified-Since"))
    if (since !== null && seconds(object.uploaded) > since) return 412
  }
  const ifNoneMatch = request.headers.get("If-None-Match")
  if (ifNoneMatch !== null) {
    const candidates = etagList(ifNoneMatch)
    if (
      candidates.includes("*") ||
      candidates.includes(etag) ||
      candidates.includes(object.etag)
    )
      return 304
  } else {
    const since = parseHttpDate(request.headers.get("If-Modified-Since"))
    if (since !== null && seconds(object.uploaded) <= since) return 304
  }
  return null
}

/**
 * Only one well-formed byte range is honoured; anything else (multiple ranges, `bytes=-0`, junk)
 * is ignored and the full body is served, as the legacy server did.
 */
function isSingleRange(header: string | null): boolean {
  if (header === null) return false
  const value = header.trim()
  return /^bytes=(\d+-\d*|-\d+)$/.test(value) && !/^bytes=-0+$/.test(value)
}

/** The byte span a single-range header asks for, or null when it is unsatisfiable for `size`. */
function requestedSpan(
  header: string,
  size: number
): { offset: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match) return null
  const [, first, last] = match
  if (first === "") {
    const suffix = Number(last)
    if (!(suffix > 0) || size === 0) return null
    return { offset: Math.max(size - suffix, 0), end: size - 1 }
  }
  const offset = Number(first)
  if (offset >= size) return null
  const end = last === "" ? size - 1 : Math.min(Number(last), size - 1)
  return end >= offset ? { offset, end } : null
}

/** `If-Range` keeps the Range only while the validator still matches. */
function rangeAllowed(request: Request, object: R2Object): boolean {
  const ifRange = request.headers.get("If-Range")
  if (ifRange === null) return true
  const value = ifRange.trim()
  if (value.startsWith('"') || value.startsWith("W/"))
    return !value.startsWith("W/") && value === quotedEtag(object)
  const date = parseHttpDate(value)
  return date !== null && seconds(object.uploaded) === date
}

function fileHeaders(object: R2Object, key: string): Headers {
  const headers = new Headers()
  headers.set("Accept-Ranges", "bytes")
  const contentType = withUtf8Charset(
    object.httpMetadata?.contentType ?? "application/octet-stream"
  )
  headers.set("Content-Type", contentType)
  applyStoredContentHardening(headers, contentType)
  headers.set("ETag", quotedEtag(object))
  headers.set("Last-Modified", logicalMtime(object).toUTCString())
  const meta = object.httpMetadata
  if (meta?.contentDisposition)
    headers.set("Content-Disposition", meta.contentDisposition)
  if (meta?.contentEncoding)
    headers.set("Content-Encoding", meta.contentEncoding)
  if (meta?.contentLanguage)
    headers.set("Content-Language", meta.contentLanguage)
  if (isV1ThumbnailKey(key)) {
    // Content-addressed: the bytes behind a digest never change.
    headers.set("Cache-Control", "max-age=31536000")
  } else {
    // Media loads natively (<img>/<video>); revalidate so an overwritten file is never shown stale.
    headers.set("Cache-Control", meta?.cacheControl ?? "private, no-cache")
  }
  return headers
}

function notModified(object: R2Object): Response {
  return new Response(null, {
    status: 304,
    headers: {
      ETag: quotedEtag(object),
      "Last-Modified": logicalMtime(object).toUTCString(),
    },
  })
}

function redirectToCollection(url: URL): Response {
  const location = new URL(url)
  location.pathname = `${location.pathname}/`
  return new Response(null, {
    status: 301,
    headers: { Location: location.toString() },
  })
}

async function collectionOrMissing(ctx: DavContext): Promise<Response> {
  if (await ctx.storage.hasChildren(ctx.key))
    return redirectToCollection(ctx.url)
  throw davError(404, "Not Found")
}

async function serveListing(ctx: DavContext, head: boolean): Promise<Response> {
  const { key, storage, principal } = ctx
  if (key !== "" && !(await storage.isDirectory(key)))
    throw davError(404, "Not Found")
  const prefix = key === "" ? "" : `${key}/`
  const entries: ListingEntry[] = (await storage.listAllChildren(prefix))
    .filter((entry) => canSee(principal, entry.key))
    .map((entry) =>
      entry.kind === "dir"
        ? {
            name: entry.name,
            href: resourceHref(entry.key, true),
            isCollection: true,
            size: null,
            modified: null,
            contentType: "",
          }
        : {
            name: entry.name,
            href: resourceHref(entry.key, false),
            isCollection: false,
            size: entry.object.size,
            modified: logicalMtime(entry.object),
            contentType:
              entry.object.httpMetadata?.contentType ??
              "application/octet-stream",
          }
    )
    .sort((a, b) =>
      a.isCollection !== b.isCollection
        ? a.isCollection
          ? -1
          : 1
        : a.name.localeCompare(b.name)
    )
  const headers = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
  }
  if (head) return new Response(null, { status: 200, headers })
  return new Response(
    renderListingPage({ lang: listingLang(ctx.request), path: key, entries }),
    { status: 200, headers }
  )
}

export async function handleGet(
  ctx: DavContext,
  head = false
): Promise<Response> {
  const { request, storage, key } = ctx
  if (ctx.trailingSlash || key === "") return serveListing(ctx, head)

  const conditional = CONDITIONAL_HEADERS.some((name) =>
    request.headers.has(name)
  )
  let meta: R2Object | null = null
  if (head || conditional) {
    meta = await storage.head(key)
    if (meta === null) return collectionOrMissing(ctx)
    if (isDirectoryMarker(meta)) return redirectToCollection(ctx.url)
    const verdict = evaluateConditions(request, meta)
    if (verdict === 304) return notModified(meta)
    if (verdict === 412) throw davError(412, "Precondition Failed")
  }

  if (head) {
    const headers = fileHeaders(meta!, key)
    headers.set("Content-Length", String(meta!.size))
    return new Response(null, { status: 200, headers })
  }

  const wantsRange =
    isSingleRange(request.headers.get("Range")) &&
    (meta === null || rangeAllowed(request, meta))
  let object: R2ObjectBody | R2Object | null
  try {
    object = await storage.get(
      key,
      wantsRange ? { range: request.headers } : undefined
    )
  } catch {
    // Malformed or unsatisfiable Range: R2 throws; fall back to the full body (legacy behaviour).
    object = await storage.get(key)
  }
  if (object === null) return collectionOrMissing(ctx)
  if (isDirectoryMarker(object)) {
    if ("body" in object) await object.body.cancel()
    return redirectToCollection(ctx.url)
  }
  if (!("body" in object)) throw davError(412, "Precondition Failed")

  let body: R2ObjectBody = object
  const refetchWhole = async (): Promise<R2ObjectBody> => {
    await body.body.cancel()
    const whole = await storage.get(key)
    if (whole === null || !("body" in whole)) throw davError(404, "Not Found")
    return whole
  }

  let span: { offset: number; end: number } | null = null
  if (wantsRange) {
    if (meta === null && !rangeAllowed(request, body)) {
      // If-Range without other conditionals: the validator changed, serve the whole representation.
      body = await refetchWhole()
    } else {
      // Trust the span computed from the request; if R2 reports something else (or the range is
      // unsatisfiable), serve the whole body as the legacy server did.
      const requested = requestedSpan(request.headers.get("Range")!, body.size)
      const reported = body.range as
        { offset?: number; length?: number; suffix?: number } | undefined
      const reportedOffset =
        typeof reported?.suffix === "number"
          ? Math.max(body.size - reported.suffix, 0)
          : (reported?.offset ?? 0)
      if (requested && reportedOffset === requested.offset) span = requested
      else body = await refetchWhole()
    }
  }

  const headers = fileHeaders(body, key)
  if (span) {
    headers.set(
      "Content-Range",
      `bytes ${span.offset}-${span.end}/${body.size}`
    )
    headers.set("Content-Length", String(span.end - span.offset + 1))
    return new Response(body.body, { status: 206, headers })
  }
  headers.set("Content-Length", String(body.size))
  return new Response(body.body, { status: 200, headers })
}
