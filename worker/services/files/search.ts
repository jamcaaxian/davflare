/**
 * `GET /api/search`: a scan of R2 keys (there is no index — metadata lives in R2).
 *
 * Match modes (`match=`):
 *   (default)   case-insensitive substring of the full key (legacy)
 *   `name`      the file name equals `q`, case-insensitive (legacy #147, docs-site image fallback)
 *   `filename`  substring of the file name only (v2; what the web app's search box uses)
 *
 * v2 scanning: pages of 1000 keys (R2's maximum; legacy used 100), the internal `_$flaredrive$/` range
 * is jumped over instead of read page by page, and results stop at exactly `limit`. The cursor is
 * `k.<base64url(last key)>` and resumes with `startAfter`, so nothing on a page is lost or repeated;
 * a raw R2 cursor is still accepted.
 */
import type { SearchItem, SearchResponse } from "@shared/api/files"
import { INTERNAL_PREFIX } from "@shared/constants"
import { isInternalKey } from "@shared/paths"
import { base64UrlDecode, base64UrlEncode } from "../../core/security"
import type { Env } from "../../env"

export type SearchMatch = "contains" | "name" | "filename"

/** `limit` as sent (query string or number): an integer clamped to 1–500, default 100 (legacy). */
export function searchLimit(raw: string | number | null | undefined): number {
  const requested = Number(
    raw === undefined || raw === null || raw === "" ? "100" : raw
  )
  return Number.isFinite(requested)
    ? Math.min(Math.max(Math.trunc(requested), 1), 500)
    : 100
}

export interface SearchInput {
  /** Raw query (trimmed by the caller); empty ⇒ no results. */
  query: string
  limit: number
  cursor?: string
  /** Key prefix to confine the scan to (`""` = whole drive). */
  prefix: string
  match: SearchMatch
}

const SCAN_PAGE = 1000
const CURSOR_TAG = "k."
/** Greater than every key in the internal range (U+10FFFF is the largest code point). */
const AFTER_INTERNAL = `${INTERNAL_PREFIX}\u{10FFFF}`

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export function encodeSearchCursor(lastKey: string): string {
  return `${CURSOR_TAG}${base64UrlEncode(encoder.encode(lastKey))}`
}

function decodeSearchCursor(
  cursor: string
): { startAfter: string } | { cursor: string } {
  if (cursor.startsWith(CURSOR_TAG)) {
    try {
      return {
        startAfter: decoder.decode(
          base64UrlDecode(cursor.slice(CURSOR_TAG.length))
        ),
      }
    } catch {
      return { startAfter: "" }
    }
  }
  return { cursor }
}

function matcher(query: string, match: SearchMatch): (key: string) => boolean {
  const needle = query.toLowerCase()
  const fileName = (key: string) =>
    key.slice(key.lastIndexOf("/") + 1).toLowerCase()
  if (match === "name") return (key) => fileName(key) === needle
  if (match === "filename") return (key) => fileName(key).includes(needle)
  return (key) => key.toLowerCase().includes(needle)
}

function toItem(object: R2Object): SearchItem {
  return {
    key: object.key,
    size: object.size,
    uploaded: object.uploaded.toISOString(),
    contentType: object.httpMetadata?.contentType || "",
    thumbnail: object.customMetadata?.thumbnail || "",
    etag: object.httpEtag,
  }
}

export async function searchObjects(
  env: Env,
  input: SearchInput
): Promise<SearchResponse> {
  const query = input.query.trim()
  if (!query || isInternalKey(input.prefix.replace(/\/+$/, "")))
    return { items: [], hasMore: false }
  const matches = matcher(query, input.match)
  const items: SearchItem[] = []

  let position = input.cursor
    ? decodeSearchCursor(input.cursor)
    : { startAfter: "" }
  for (;;) {
    const listing = await env.BUCKET.list({
      prefix: input.prefix || undefined,
      limit: SCAN_PAGE,
      include: ["httpMetadata", "customMetadata"],
      ...("cursor" in position
        ? { cursor: position.cursor }
        : position.startAfter
          ? { startAfter: position.startAfter }
          : {}),
    })
    const objects = listing.objects
    for (let index = 0; index < objects.length; index++) {
      const object = objects[index]!
      if (isInternalKey(object.key) || !matches(object.key)) continue
      items.push(toItem(object))
      if (items.length >= input.limit) {
        const more = index < objects.length - 1 || listing.truncated
        return more
          ? { items, hasMore: true, nextCursor: encodeSearchCursor(object.key) }
          : { items, hasMore: false }
      }
    }
    if (!listing.truncated) return { items, hasMore: false }
    const last = objects[objects.length - 1]
    // Internal keys sort as one contiguous range: skip the rest of it in one step.
    position =
      last && last.key.startsWith(INTERNAL_PREFIX) && AFTER_INTERNAL > last.key
        ? { startAfter: AFTER_INTERNAL }
        : { cursor: listing.cursor }
  }
}
