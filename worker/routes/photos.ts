/**
 * `GET /api/photos` (media across the drive merged with the photo index) and
 * `POST /api/photos/meta` (merge metadata into a folder's index). Contract: shared/api/photos.ts.
 */
import {
  PHOTO_META_MAX_ENTRIES,
  PHOTOS_PAGE_DEFAULT,
  PHOTOS_PAGE_MAX,
  type PhotoMetaEntry,
  type PhotoMetaResponse,
  type PhotosResponse,
} from "@shared/api/photos"
import { isThumbEtag, unquoteEtag } from "@shared/api/thumbs"
import { joinKey, normalizeFolderPrefix, normalizeKey } from "@shared/paths"
import {
  assertWithinRoot,
  principalRoot,
  requireScope,
  requireWritable,
} from "../core/auth"
import { badRequest, expectKey, json } from "../core/http"
import { isRecord, parseIntParam, readJson } from "../core/validate"
import { createRouter } from "../hono"
import { mergePhotoIndex } from "../services/photos/index-file"
import { scanMedia } from "../services/photos/scan"

export const photosRoutes = createRouter()

photosRoutes.get("/", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  const url = new URL(c.req.url)

  const rawPrefix = url.searchParams.get("prefix")
  const root = principalRoot(principal)
  // A confined token walks its own root by default.
  const prefix = rawPrefix
    ? expectKey(normalizeFolderPrefix(rawPrefix))
    : root
      ? `${root}/`
      : ""
  assertWithinRoot(principal, prefix.replace(/\/$/, ""))

  const limit = parseIntParam(url.searchParams.get("limit"), 1, PHOTOS_PAGE_MAX)
  if (limit === undefined)
    throw badRequest(`limit 需为 1-${PHOTOS_PAGE_MAX} 的整数`)

  const body: PhotosResponse = await scanMedia(c.env.BUCKET, prefix, {
    cursor: url.searchParams.get("cursor"),
    limit: limit ?? PHOTOS_PAGE_DEFAULT,
  })
  return json(body)
})

/* —— POST /meta ————————————————————————————————————————————————————————————————— */

const MAX_TEXT = 200

function finite(value: unknown, min: number, max: number): number | undefined {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max
    ? value
    : undefined
}

function text(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim().slice(0, MAX_TEXT)
  return trimmed || undefined
}

/** ISO 8601 date-time, with or without an offset (floating local time). */
function isoDate(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 40) return undefined
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})?$/.test(
      value
    )
  )
    return undefined
  return Number.isNaN(new Date(value).getTime()) ? undefined : value
}

/** Validates one entry; unknown fields are dropped, invalid optional fields are ignored. */
export function sanitizeEntry(raw: unknown): PhotoMetaEntry | null {
  if (!isRecord(raw)) return null
  const etag = typeof raw.etag === "string" ? unquoteEtag(raw.etag) : ""
  const w = finite(raw.w, 1, 100_000)
  const h = finite(raw.h, 1, 100_000)
  if (!isThumbEtag(etag) || w === undefined || h === undefined) return null
  const entry: PhotoMetaEntry = { etag, w: Math.round(w), h: Math.round(h) }
  const v = finite(raw.v, 1, 1000)
  if (v !== undefined) entry.v = Math.round(v)
  const taken = isoDate(raw.taken)
  if (taken) entry.taken = taken
  const durationMs = finite(raw.durationMs, 0, 1e9)
  if (durationMs !== undefined) entry.durationMs = Math.round(durationMs)
  const camera = text(raw.camera)
  if (camera) entry.camera = camera
  const lens = text(raw.lens)
  if (lens) entry.lens = lens
  const iso = finite(raw.iso, 1, 10_000_000)
  if (iso !== undefined) entry.iso = Math.round(iso)
  const fNumber = finite(raw.fNumber, 0.1, 1000)
  if (fNumber !== undefined) entry.fNumber = fNumber
  const exposure = text(raw.exposure)
  if (exposure) entry.exposure = exposure.slice(0, 20)
  const focalLength = finite(raw.focalLength, 0.1, 100_000)
  if (focalLength !== undefined) entry.focalLength = focalLength
  if (isRecord(raw.gps)) {
    const lat = finite(raw.gps.lat, -90, 90)
    const lng = finite(raw.gps.lng, -180, 180)
    if (lat !== undefined && lng !== undefined) entry.gps = { lat, lng }
  }
  return entry
}

photosRoutes.post("/meta", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  requireWritable(principal)

  const body = await readJson(c.req.raw, 2 * 1024 * 1024)
  if (
    !isRecord(body) ||
    typeof body.dir !== "string" ||
    !isRecord(body.entries)
  ) {
    throw badRequest("Expected { dir, entries }")
  }
  const dir = body.dir === "" ? "" : expectKey(normalizeKey(body.dir))
  assertWithinRoot(principal, dir)

  const names = Object.keys(body.entries)
  if (names.length > PHOTO_META_MAX_ENTRIES) {
    throw badRequest(
      `At most ${PHOTO_META_MAX_ENTRIES} entries per request`,
      "too_many_entries"
    )
  }
  const entries: Record<string, PhotoMetaEntry> = {}
  for (const name of names) {
    // Names are single path segments inside `dir`.
    if (!name || name.includes("/") || name === "." || name === "..") continue
    if (normalizeKey(joinKey(dir, name)).ok !== true) continue
    const entry = sanitizeEntry(body.entries[name])
    if (entry) entries[name] = entry
  }

  const response: PhotoMetaResponse = {
    updated: await mergePhotoIndex(c.env.BUCKET, dir, entries),
  }
  return json(response)
})
