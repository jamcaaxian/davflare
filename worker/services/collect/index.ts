/**
 * File request links ("collect"): records, limits, names and the CAS update loop.
 * Ported from legacy/functions/_collect.ts (the security model is unchanged):
 *
 * - Collect tokens and share tokens are different types: records live under different prefixes,
 *   each endpoint reads only its own, and collect records carry `kind: "collect"` + `folder`.
 * - The anonymous side only writes: it never lists, never returns existing objects or metadata,
 *   and never returns the server-chosen final name (that would reveal existing names).
 * - Upload ids are bound to the token (the record's pending table); parts go to an internal
 *   staging key, and the finished file is copied into the folder with "only if absent" writes.
 * - Limits are checked at create (declared size) and complete (actual size); counters change
 *   through an etag CAS loop.
 */
import {
  COLLECT_MAX_EXPIRY_HOURS,
  COLLECT_MAX_FILE_BYTES,
  COLLECT_MAX_FILES,
  COLLECT_MAX_PENDING,
  COLLECT_MAX_TOTAL_BYTES,
  COLLECT_NOTE_MAX,
  COLLECT_PART_SIZE,
  type CollectLimits,
  type CollectStatus,
  type CollectView,
} from "@shared/api/collect"
import { R2_KEYS, SITES_PREFIX } from "@shared/constants"
import { isInternalKey, splitNameExt } from "@shared/paths"
import { isDirectoryMarker } from "../../core/storage"

export {
  COLLECT_MAX_EXPIRY_HOURS,
  COLLECT_MAX_FILE_BYTES,
  COLLECT_MAX_FILES,
  COLLECT_MAX_PENDING,
  COLLECT_MAX_TOTAL_BYTES,
  COLLECT_NOTE_MAX,
  COLLECT_PART_SIZE,
}

/** An upload that started over 24 h ago stops counting (R2 drops unfinished multipart after 7 days). */
export const COLLECT_PENDING_TTL_MS = 24 * 60 * 60 * 1000
/** No new part for an hour ⇒ abandoned; its slot frees up. */
export const COLLECT_PENDING_IDLE_MS = 60 * 60 * 1000
/** Refresh a pending entry's "last seen" at most this often (each write costs subrequests and CAS contention). */
export const COLLECT_PENDING_TOUCH_MS = 10 * 60 * 1000
export const COLLECT_NAME_MAX = 180
const CAS_ATTEMPTS = 5
const TOKEN_RE = /^[a-f0-9]{32}$/
const UPLOAD_ID_MAX = 1024

export interface CollectPending {
  staging: string
  name: string
  size: number
  contentType: string
  at: string
  /** Last recorded part (throttled); equals `at` before any part. */
  seen?: string
}

export interface CollectRecord {
  kind: "collect"
  version: 1
  folder: string
  note: string
  createdAt: string
  expiresAt: string
  disabledAt: string | null
  limits: CollectLimits
  usage: { files: number; bytes: number }
  pending: Record<string, CollectPending>
}

export const DEFAULT_COLLECT_LIMITS: CollectLimits = {
  maxFileBytes: COLLECT_MAX_FILE_BYTES,
  maxFiles: COLLECT_MAX_FILES,
  maxTotalBytes: COLLECT_MAX_TOTAL_BYTES,
}

export function isCollectToken(token: unknown): token is string {
  return typeof token === "string" && TOKEN_RE.test(token)
}

export function newCollectToken(): string {
  return crypto.randomUUID().replaceAll("-", "")
}

export function collectRecordKey(token: string): string {
  return `${R2_KEYS.collects}${token}.json`
}

export function collectStagingPrefix(token: string): string {
  return `${R2_KEYS.collectStaging}${token}/`
}

export function collectStagingKey(token: string): string {
  return `${collectStagingPrefix(token)}${crypto.randomUUID().replaceAll("-", "")}`
}

export function hasOwn<T>(map: Record<string, T>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(map, key)
}

function finiteNonNegative(value: unknown, fallback: number): number {
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : fallback
}

/** Stored limits can only be stricter than the defaults (a tampered record cannot raise them). */
function clampLimit(value: unknown, max: number): number {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return max
  return Math.min(Math.floor(n), max)
}

/** Validate and normalise a stored record; anything malformed is "not found". */
export function parseCollectRecord(raw: unknown): CollectRecord | null {
  if (!raw || typeof raw !== "object") return null
  const data = raw as Record<string, unknown>
  if (data.kind !== "collect") return null
  const folder = typeof data.folder === "string" ? data.folder : ""
  if (
    !folder ||
    isInternalKey(folder) ||
    folder.startsWith("/") ||
    folder.endsWith("/")
  )
    return null
  const expiresAt = typeof data.expiresAt === "string" ? data.expiresAt : ""
  if (!Number.isFinite(Date.parse(expiresAt))) return null
  const limits = (data.limits || {}) as Record<string, unknown>
  const usage = (data.usage || {}) as Record<string, unknown>
  const pendingRaw =
    data.pending &&
    typeof data.pending === "object" &&
    !Array.isArray(data.pending)
      ? (data.pending as Record<string, unknown>)
      : {}
  const pending: Record<string, CollectPending> = {}
  for (const id of Object.keys(pendingRaw)) {
    const entry = pendingRaw[id] as Record<string, unknown> | null
    if (!entry || typeof entry !== "object") continue
    if (
      typeof entry.staging !== "string" ||
      !entry.staging.startsWith(R2_KEYS.collectStaging)
    )
      continue
    pending[id] = {
      staging: entry.staging,
      name: typeof entry.name === "string" ? entry.name : "file",
      size: finiteNonNegative(entry.size, 0),
      contentType:
        typeof entry.contentType === "string"
          ? entry.contentType
          : "application/octet-stream",
      at: typeof entry.at === "string" ? entry.at : new Date(0).toISOString(),
      ...(typeof entry.seen === "string" ? { seen: entry.seen } : {}),
    }
  }
  return {
    kind: "collect",
    version: 1,
    folder,
    note:
      typeof data.note === "string" ? data.note.slice(0, COLLECT_NOTE_MAX) : "",
    createdAt: typeof data.createdAt === "string" ? data.createdAt : "",
    expiresAt,
    disabledAt: typeof data.disabledAt === "string" ? data.disabledAt : null,
    limits: {
      maxFileBytes: clampLimit(limits.maxFileBytes, COLLECT_MAX_FILE_BYTES),
      maxFiles: clampLimit(limits.maxFiles, COLLECT_MAX_FILES),
      maxTotalBytes: clampLimit(limits.maxTotalBytes, COLLECT_MAX_TOTAL_BYTES),
    },
    usage: {
      files: finiteNonNegative(usage.files, 0),
      bytes: finiteNonNegative(usage.bytes, 0),
    },
    pending,
  }
}

export function collectStatus(
  record: CollectRecord,
  now = Date.now()
): CollectStatus {
  if (record.disabledAt) return "disabled"
  if (Date.parse(record.expiresAt) <= now) return "expired"
  return "active"
}

export function pendingLastActive(entry: CollectPending): number {
  const at = Date.parse(entry.at)
  const seen = entry.seen === undefined ? NaN : Date.parse(entry.seen)
  return Number.isFinite(seen) && seen > at ? seen : at
}

/** Still holding a slot: started under 24 h ago and active within the last hour. */
export function isPendingLive(
  entry: CollectPending,
  now = Date.now()
): boolean {
  const at = Date.parse(entry.at)
  if (!Number.isFinite(at) || now - at >= COLLECT_PENDING_TTL_MS) return false
  return now - pendingLastActive(entry) < COLLECT_PENDING_IDLE_MS
}

export function livePending(
  record: CollectRecord,
  now = Date.now()
): CollectPending[] {
  return Object.values(record.pending).filter((entry) =>
    isPendingLive(entry, now)
  )
}

/** Drop dead pending entries; returns [uploadId, staging] pairs to abort once the record is saved. */
export function prunePending(
  record: CollectRecord,
  now = Date.now()
): Array<[string, string]> {
  const pruned: Array<[string, string]> = []
  for (const id of Object.keys(record.pending)) {
    if (!isPendingLive(record.pending[id]!, now)) {
      pruned.push([id, record.pending[id]!.staging])
      delete record.pending[id]
    }
  }
  return pruned
}

/** Quota left after completed and in-flight uploads (shown on the page). */
export function collectRemaining(record: CollectRecord, now = Date.now()) {
  const live = livePending(record, now)
  const files = Math.max(
    0,
    record.limits.maxFiles - record.usage.files - live.length
  )
  const bytes = Math.max(
    0,
    record.limits.maxTotalBytes -
      record.usage.bytes -
      live.reduce((sum, entry) => sum + entry.size, 0)
  )
  return { files, bytes }
}

export function collectView(
  token: string,
  record: CollectRecord,
  origin: string,
  now = Date.now()
): CollectView {
  const folder = record.folder
  return {
    token,
    url: `${origin}/collect/${token}`,
    folder,
    name: folder.split("/").pop() || folder,
    note: record.note,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    disabledAt: record.disabledAt,
    status: collectStatus(record, now),
    limits: record.limits,
    usage: record.usage,
    pendingCount: livePending(record, now).length,
  }
}

export async function loadCollect(
  bucket: R2Bucket,
  token: string
): Promise<{ record: CollectRecord; etag: string } | null> {
  if (!isCollectToken(token)) return null
  const object = await bucket.get(collectRecordKey(token))
  if (object === null) return null
  let parsed: unknown
  try {
    parsed = await object.json()
  } catch {
    return null
  }
  const record = parseCollectRecord(parsed)
  return record ? { record, etag: object.etag } : null
}

export async function saveCollectRecord(
  bucket: R2Bucket,
  token: string,
  record: CollectRecord,
  onlyIf?: R2Conditional
): Promise<boolean> {
  const result = await bucket.put(
    collectRecordKey(token),
    JSON.stringify(record),
    {
      httpMetadata: { contentType: "application/json" },
      ...(onlyIf ? { onlyIf } : {}),
    }
  )
  return result !== null
}

export type MutateResult<T> =
  { ok: true; result: T } | { ok: false; reason: "missing" | "conflict" }

/**
 * Read → modify → conditional write (etagMatches), retried on conflict. Every counter change goes
 * through here so concurrent requests never overwrite each other; after CAS_ATTEMPTS conflicts the
 * caller answers "busy" and rolls back its side effects. The one relaxation: complete reserves
 * quota before writing the target and rolls back on failure; if that rollback also conflicts the
 * quota over-counts (conservative — never over the limit).
 */
export async function mutateCollect<T>(
  bucket: R2Bucket,
  token: string,
  fn: (record: CollectRecord) => { write: boolean; result: T }
): Promise<MutateResult<T>> {
  for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
    const loaded = await loadCollect(bucket, token)
    if (!loaded) return { ok: false, reason: "missing" }
    const { write, result } = fn(loaded.record)
    if (!write) return { ok: true, result }
    if (
      await saveCollectRecord(bucket, token, loaded.record, {
        etagMatches: loaded.etag,
      })
    ) {
      return { ok: true, result }
    }
  }
  return { ok: false, reason: "conflict" }
}

/** The destination still exists (marker object or prefix-only folder). */
export async function collectFolderExists(
  bucket: R2Bucket,
  folder: string
): Promise<boolean> {
  const head = await bucket.head(folder)
  if (head !== null) return isDirectoryMarker(head)
  const listing = await bucket.list({ prefix: `${folder}/`, limit: 1 })
  return listing.objects.length > 0 || listing.delimitedPrefixes.length > 0
}

/** Collect links may not target the public sites tree or internal keys. */
export function isForbiddenCollectFolder(folder: string): boolean {
  const sitesRoot = SITES_PREFIX.replace(/\/$/, "")
  return (
    folder === sitesRoot ||
    folder.startsWith(SITES_PREFIX) ||
    isInternalKey(folder)
  )
}

// Control, C1, soft hyphen, zero-width/invisible fillers and bidi overrides ("gpj.exe" spoofing).
const STRIP_CHARS_RE =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u115f\u1160\u180e\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u2069\u3164\ufeff\uffa0\ufff9-\ufffb]/g
// Lone surrogates become U+FFFD in UTF-8 keys, so head and put could see different keys.
const LONE_SURROGATE_RE =
  /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g
// Windows-reserved characters, so a download lands on any OS.
const RESERVED_CHARS_RE = /[<>:"|?*]/g
// No `%XX` sequences survive: a client that decodes again must not see different names.
const PERCENT_ESCAPE_RE = /%(?=[0-9a-fA-F]{2})/g
const WINDOWS_DEVICE_RE =
  /^(con|prn|aux|nul|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])(\.|$)/i

const utf8 = new TextEncoder()

export function utf8Length(value: string): number {
  return utf8.encode(value).length
}

/** Cut by code points so the UTF-8 length stays within `maxBytes` (never splits a surrogate pair). */
function truncateUtf8(value: string, maxBytes: number): string {
  if (utf8Length(value) <= maxBytes) return value
  let out = ""
  let bytes = 0
  for (const ch of value) {
    const size = utf8Length(ch)
    if (bytes + size > maxBytes) break
    out += ch
    bytes += size
  }
  return out
}

function truncateName(
  name: string,
  maxChars: number,
  maxBytes: number
): string {
  const chars = Array.from(name)
  if (chars.length <= maxChars && utf8Length(name) <= maxBytes) return name
  const { stem, ext } = splitNameExt(name)
  const extChars = Array.from(ext).length
  const extBytes = utf8Length(ext)
  if (ext && extChars <= 16 && extChars < maxChars && extBytes < maxBytes) {
    const stemPart = Array.from(stem)
      .slice(0, maxChars - extChars)
      .join("")
    return `${truncateUtf8(stemPart, maxBytes - extBytes)}${ext}`
  }
  return truncateUtf8(chars.slice(0, maxChars).join(""), maxBytes)
}

/** Most file systems allow 255-byte names; leave room for a collision suffix ("-xxxxxxxx"). */
export const COLLECT_NAME_MAX_BYTES = 240
const COLLECT_SUFFIX_MAX_BYTES = 9
const R2_KEY_MAX_BYTES = 1024
/** folder + "/" + longest name + suffix must fit R2's 1024-byte keys. */
export const COLLECT_FOLDER_MAX_BYTES =
  R2_KEY_MAX_BYTES - 1 - COLLECT_NAME_MAX_BYTES - COLLECT_SUFFIX_MAX_BYTES

/** Bytes a name may use under `folder` (old over-long folders still get at least one byte). */
export function collectNameBudget(folder: string): number {
  const room =
    R2_KEY_MAX_BYTES - 1 - COLLECT_SUFFIX_MAX_BYTES - utf8Length(folder)
  return Math.max(1, Math.min(COLLECT_NAME_MAX_BYTES, room))
}

function trimEdges(name: string): string {
  return name.replace(/^[\s.]+/, "").replace(/[\s.]+$/, "")
}

/**
 * The server picks the final name: last path segment only, invisible/bidi/control characters and
 * lone surrogates removed, Windows-reserved characters and `%XX` escapes replaced, leading/trailing
 * spaces and dots trimmed (no ".", ".." or hidden files), Windows device names prefixed, truncated
 * by code points and UTF-8 bytes; "file" when nothing is left.
 */
export function sanitizeCollectName(
  raw: unknown,
  maxBytes = COLLECT_NAME_MAX_BYTES
): string {
  let name = typeof raw === "string" ? raw : ""
  name = name.replace(LONE_SURROGATE_RE, "")
  try {
    name = name.normalize("NFC")
  } catch {
    // keep as-is
  }
  const segments = name.split(/[\\/]/)
  name = segments[segments.length - 1] ?? ""
  name = name
    .replace(STRIP_CHARS_RE, "")
    .replace(RESERVED_CHARS_RE, "_")
    .replace(PERCENT_ESCAPE_RE, "_")
  name = trimEdges(name)
  if (WINDOWS_DEVICE_RE.test(name)) name = `_${name}`
  const budget = Math.max(
    1,
    Math.min(COLLECT_NAME_MAX_BYTES, Math.floor(maxBytes))
  )
  name = trimEdges(truncateName(name, COLLECT_NAME_MAX, budget))
  if (!name) return "file"
  if (name === "_$flaredrive$") return `_${name}`
  return name
}

/** Candidate names: the name, then name-2 … name-99, then two random suffixes. */
export function* collectNameCandidates(name: string): Generator<string> {
  yield name
  const { stem, ext } = splitNameExt(name)
  for (let n = 2; n < 100; n++) yield `${stem}-${n}${ext}`
  for (let i = 0; i < 2; i++)
    yield `${stem}-${crypto.randomUUID().replaceAll("-", "").slice(0, 8)}${ext}`
}

// Only passive types are kept; everything else (text/html, image/svg+xml, XML, JS, …) is stored as
// application/octet-stream so received files never render as active documents on the drive origin.
const PASSIVE_TYPE_RE =
  /^(image\/(png|jpeg|gif|webp|avif|bmp|heic|heif|tiff)|video\/(mp4|webm|ogg|quicktime|x-matroska|x-msvideo|mpeg|3gpp)|audio\/(mpeg|mp4|ogg|wav|x-wav|webm|aac|flac|x-flac|x-m4a)|application\/pdf|text\/plain|text\/csv|text\/markdown|application\/json|application\/zip|application\/x-zip-compressed|application\/x-7z-compressed|application\/x-rar-compressed|application\/vnd\.rar|application\/gzip|application\/x-tar|application\/msword|application\/vnd\.ms-(excel|powerpoint)|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation)|application\/vnd\.oasis\.opendocument\.(text|spreadsheet|presentation))$/

export function safeCollectContentType(declared: unknown): string {
  const type =
    typeof declared === "string"
      ? declared.trim().toLowerCase().split(";")[0]!.trim()
      : ""
  return PASSIVE_TYPE_RE.test(type) ? type : "application/octet-stream"
}

export function isValidUploadId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= UPLOAD_ID_MAX
  )
}

export function collectPartCount(size: number): number {
  return Math.max(1, Math.ceil(size / COLLECT_PART_SIZE))
}

/** Exact byte length part `partNumber` must have (the last part is the remainder). */
export function expectedPartLength(size: number, partNumber: number): number {
  const count = collectPartCount(size)
  if (partNumber < count) return COLLECT_PART_SIZE
  return size - (count - 1) * COLLECT_PART_SIZE
}

/** Best-effort abort (already finished or missing uploads are ignored). */
export async function abortCollectUpload(
  bucket: R2Bucket,
  staging: string,
  uploadId: string
): Promise<void> {
  try {
    await bucket.resumeMultipartUpload(staging, uploadId).abort()
  } catch {
    // already completed / aborted / expired
  }
}

const NOTE_STRIP_RE =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g

export function sanitizeCollectNote(raw: unknown): string {
  if (typeof raw !== "string") return ""
  return Array.from(raw.replace(NOTE_STRIP_RE, "").trim())
    .slice(0, COLLECT_NOTE_MAX)
    .join("")
}
