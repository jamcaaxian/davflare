/**
 * Trash record format (legacy, docs/architecture.md §3.5):
 *   record  `_$flaredrive$/trash/{id}.json`  { originalKey, name, deletedAt, size, virtualDir, items[{source,target}], state? }
 *   copies  `_$flaredrive$/trash/{id}/…`     id = `${Date.now()}-${uuid}`
 *
 * v2 also writes a summary into the record object's customMetadata (`trash: "1"`, percent-encoded
 * originalKey/name, size, deletedAt, state) so the trash can be listed from one R2 listing instead of
 * one GET per record. Legacy records without it are read from their JSON body.
 */
import { R2_KEYS } from "@shared/constants"
import type { Env } from "../../env"

export interface TrashItem {
  source: string
  target: string
}

export interface TrashRecord {
  originalKey: string
  name: string
  deletedAt: string
  size: number
  /** The deleted folder had no marker object (prefix-only); restore recreates one. */
  virtualDir: boolean
  items: TrashItem[]
  /** Present only while a move is in progress (or was interrupted). */
  state?: "moving"
  /** v2: the entry is a folder. Records written before this field existed are inferred (`recordIsDir`). */
  isDir?: boolean
}

export interface TrashSummary {
  originalKey: string
  name: string
  deletedAt: string
  size: number
  pending: boolean
  /** null: the metadata predates the `dir` field; read the record to find out. */
  isDir: boolean | null
}

/** Ids are generated as `${Date.now()}-${hex}`; anything else is refused before it reaches a key. */
export const TRASH_ID_RE = /^[A-Za-z0-9._-]{1,200}$/

export function trashRecordKey(id: string): string {
  return `${R2_KEYS.trash}${id}.json`
}

export function trashObjectPrefix(id: string): string {
  return `${R2_KEYS.trash}${id}/`
}

export function createTrashId(now = Date.now()): string {
  return `${now}-${crypto.randomUUID().replaceAll("-", "")}`
}

/** Deletion time encoded in the id (ms), when the id has the generated shape. */
export function trashIdTime(id: string): number | undefined {
  const match = /^(\d{10,16})-/.exec(id)
  if (!match) return undefined
  const value = Number(match[1])
  return Number.isSafeInteger(value) ? value : undefined
}

export async function writeRecord(
  env: Env,
  id: string,
  record: TrashRecord
): Promise<void> {
  const customMetadata: Record<string, string> = {
    trash: "1",
    originalKey: encodeURIComponent(record.originalKey),
    name: encodeURIComponent(record.name),
    size: String(record.size),
    deletedAt: record.deletedAt,
  }
  if (record.state) customMetadata.state = record.state
  if (record.isDir !== undefined) customMetadata.dir = record.isDir ? "1" : "0"
  await env.BUCKET.put(trashRecordKey(id), JSON.stringify(record), {
    httpMetadata: { contentType: "application/json" },
    customMetadata,
  })
}

function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value)
  } catch {
    return null
  }
}

/** The summary stored on v2 record objects, or null for legacy records. */
export function summaryFromMetadata(
  meta: Record<string, string> | undefined
): TrashSummary | null {
  if (!meta || meta.trash !== "1") return null
  const originalKey = safeDecode(meta.originalKey ?? "")
  const name = safeDecode(meta.name ?? "")
  if (!originalKey || name === null) return null
  return {
    originalKey,
    name: name || originalKey.slice(originalKey.lastIndexOf("/") + 1),
    deletedAt: meta.deletedAt ?? "",
    size: Number(meta.size) || 0,
    pending: meta.state === "moving",
    isDir: meta.dir === "1" ? true : meta.dir === "0" ? false : null,
  }
}

/** Parse a record body; null when it is not a usable record. */
export function parseRecord(raw: unknown): TrashRecord | null {
  if (!raw || typeof raw !== "object") return null
  const record = raw as Partial<TrashRecord>
  if (
    typeof record.originalKey !== "string" ||
    !record.originalKey ||
    !Array.isArray(record.items)
  )
    return null
  const items = record.items.filter(
    (item): item is TrashItem =>
      !!item &&
      typeof item === "object" &&
      typeof item.source === "string" &&
      typeof item.target === "string"
  )
  return {
    originalKey: record.originalKey,
    name:
      typeof record.name === "string" && record.name
        ? record.name
        : record.originalKey.slice(record.originalKey.lastIndexOf("/") + 1),
    deletedAt: typeof record.deletedAt === "string" ? record.deletedAt : "",
    size: Number(record.size) || 0,
    virtualDir: record.virtualDir === true,
    items,
    ...(record.state === "moving" ? { state: "moving" as const } : {}),
    ...(typeof record.isDir === "boolean" ? { isDir: record.isDir } : {}),
  }
}

/**
 * Whether a record is a folder. Older records do not say: a folder has no marker (virtual), more than
 * one object, or an object below its key. A lone object at the key is a file, unless it is an empty
 * folder's zero-byte marker — `null` asks the caller to check that copy's content type.
 */
export function recordIsDir(record: TrashRecord): boolean | null {
  if (record.isDir !== undefined) return record.isDir
  if (record.virtualDir || record.items.length !== 1) return true
  const [only] = record.items
  if (only!.source !== record.originalKey) return true
  return record.size === 0 ? null : false
}

export type ReadRecordResult =
  | { ok: true; record: TrashRecord }
  | { ok: false; reason: "missing" | "corrupt" }

export async function readRecord(
  bucket: R2Bucket,
  id: string
): Promise<ReadRecordResult> {
  const object = await bucket.get(trashRecordKey(id))
  if (!object) return { ok: false, reason: "missing" }
  let parsed: unknown
  try {
    parsed = await object.json()
  } catch {
    return { ok: false, reason: "corrupt" }
  }
  const record = parseRecord(parsed)
  return record ? { ok: true, record } : { ok: false, reason: "corrupt" }
}

export interface RecordObject {
  id: string
  object: R2Object
}

/**
 * Top level of the trash: record objects (`{id}.json`) and the ids that have a copies folder
 * (`{id}/`). One delimited listing, so trashed files are never enumerated here.
 */
export async function listTrashTop(
  bucket: R2Bucket
): Promise<{ records: RecordObject[]; folders: Set<string> }> {
  const records: RecordObject[] = []
  const folders = new Set<string>()
  let cursor: string | undefined
  do {
    const listing = await bucket.list({
      prefix: R2_KEYS.trash,
      delimiter: "/",
      cursor,
      include: ["customMetadata"],
    })
    for (const object of listing.objects) {
      const rest = object.key.slice(R2_KEYS.trash.length)
      if (!rest.endsWith(".json") || rest.includes("/")) continue
      records.push({ id: rest.slice(0, -".json".length), object })
    }
    for (const prefix of listing.delimitedPrefixes) {
      folders.add(prefix.slice(R2_KEYS.trash.length).replace(/\/$/, ""))
    }
    cursor = listing.truncated ? listing.cursor : undefined
  } while (cursor)
  return { records, folders }
}

/** Every object under a trash prefix (internal keys included), at most `limit`. */
export async function listTrashObjects(
  bucket: R2Bucket,
  prefix: string,
  limit: number
): Promise<R2Object[]> {
  const objects: R2Object[] = []
  let cursor: string | undefined
  do {
    const listing = await bucket.list({
      prefix,
      cursor,
      include: ["customMetadata"],
    })
    for (const object of listing.objects) {
      if (objects.length >= limit) return objects
      objects.push(object)
    }
    cursor = listing.truncated ? listing.cursor : undefined
  } while (cursor)
  return objects
}
