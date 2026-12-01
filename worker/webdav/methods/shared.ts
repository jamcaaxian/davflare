/**
 * Helpers shared by the WebDAV method handlers.
 */
import { MTIME_HEADER, R2_KEYS } from "@shared/constants"
import { contentTypeFromName } from "../../core/contentType"
import { HttpError } from "../../core/http"
import { basename, parentKey } from "../../core/paths"
import { isDirectoryMarker, parseMtime, type Storage } from "../../core/storage"
import { davError } from "../context"
import {
  resourceFromObject,
  rootCollection,
  virtualCollection,
  type DavResource,
} from "../xml"

const V1_THUMBNAIL_RE = new RegExp(
  `^${R2_KEYS.thumbnailsV1.replace(/[$]/g, "\\$")}[a-f0-9]{16,128}\\.png$`
)

/** `_$flaredrive$/thumbnails/{digest}.png` — the only internal keys reachable through WebDAV. */
export function isV1ThumbnailKey(key: string): boolean {
  return V1_THUMBNAIL_RE.test(key)
}

/** The resource at `key` (object, virtual directory or root), or null when nothing is there. */
export async function loadResource(
  storage: Storage,
  key: string
): Promise<DavResource | null> {
  if (key === "") return rootCollection()
  const stat = await storage.stat(key)
  if (!stat) return null
  if (stat.kind === "file") return resourceFromObject(stat.object, false)
  return stat.marker
    ? resourceFromObject(stat.marker, true)
    : virtualCollection(key)
}

/** The parent of `key` must exist as a collection (marker or prefix) — else 409. */
export async function assertParentCollection(
  storage: Storage,
  key: string
): Promise<void> {
  const parent = parentKey(key)
  if (parent === "") return
  if (!(await storage.isDirectory(parent))) throw davError(409, "Conflict")
}

/** All descendants of a directory, bounded; an oversized tree is 507 before anything changes. */
export async function collectTreeOrRefuse(
  storage: Storage,
  key: string
): Promise<R2Object[]> {
  try {
    return await storage.collectTree(key)
  } catch (error) {
    throw refuseLargeTree(error)
  }
}

/** Map the storage layer's 400 `too_many_objects` to WebDAV's 507 (Insufficient Storage). */
export function refuseLargeTree(error: unknown): unknown {
  if (error instanceof HttpError && error.code === "too_many_objects") {
    return davError(
      507,
      "Too many objects for a single request; use the web app for very large folders"
    )
  }
  return error
}

/** Body length a client declared: Content-Length, or Finder's X-Expected-Entity-Length for chunked PUTs. */
export function declaredLength(request: Request): number | undefined {
  for (const name of ["Content-Length", "X-Expected-Entity-Length"]) {
    const raw = request.headers.get(name)
    if (raw !== null && /^\d+$/.test(raw.trim())) return Number(raw.trim())
  }
  return undefined
}

/** Types guessed from an extension never include anything a browser would execute or render as a page. */
const ACTIVE_TYPES = new Set([
  "text/html",
  "image/svg+xml",
  "text/javascript",
  "application/xml",
  "text/css",
])
const EXTRA_TYPES: Record<string, string> = {
  canvas: "application/json",
  markdown: "text/markdown",
}

/** Declared Content-Type, or a safe type from the extension when the client sent none / octet-stream. */
export function uploadContentType(
  request: Request,
  key: string
): string | undefined {
  const declared = (request.headers.get("Content-Type") ?? "").trim()
  const main = declared.split(";")[0]!.trim().toLowerCase()
  if (main !== "" && main !== "application/octet-stream") return declared
  const name = basename(key)
  const ext = name.includes(".")
    ? name.slice(name.lastIndexOf(".") + 1).toLowerCase()
    : ""
  const guessed = EXTRA_TYPES[ext] ?? contentTypeFromName(name)
  if (guessed && !ACTIVE_TYPES.has(guessed)) return guessed
  return declared || undefined
}

/**
 * Original modification time sent by the client: `X-OC-Mtime` (Nextcloud-style clients, Unix
 * seconds, possibly fractional) or `X-File-Mtime` (ms). `accepted` tells the handler to echo
 * `X-OC-MTime: accepted`.
 */
export function requestMtime(request: Request): {
  mtime?: number
  accepted: boolean
} {
  const oc = request.headers.get("X-OC-Mtime")
  if (oc !== null && /^\d+(\.\d+)?$/.test(oc.trim())) {
    const ms = Math.round(Number(oc.trim()) * 1000)
    if (Number.isSafeInteger(ms) && ms > 0) return { mtime: ms, accepted: true }
  }
  return {
    mtime: parseMtime(request.headers.get(MTIME_HEADER)),
    accepted: false,
  }
}

/** A file's directory-or-file state for overwrite decisions. */
export function isCollectionObject(object: R2Object | null): boolean {
  return object !== null && isDirectoryMarker(object)
}
