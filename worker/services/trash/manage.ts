/**
 * Trash management behind `/api/trash` (legacy contract: shared/api/trash.ts) and the daily cron.
 *
 * - list: one delimited listing of the trash root; v2 records carry their summary in customMetadata,
 *   legacy records are read from JSON. Expired entries are left out and purged in the background.
 * - restore: refuses when anything exists at the original key (file, marker or any child — stricter
 *   than legacy, which only checked the exact key); an interrupted move ("pending") is rolled back
 *   instead: sources that survived stay, missing ones come back from their copies.
 * - delete / empty: the record disappears first (the UI updates immediately); copies are removed
 *   within a per-request budget and anything left becomes an orphan the cron sweeps.
 * - cron: retention purge, orphaned copies, interrupted moves older than an hour are finished.
 *
 * Every pass is bounded: deleting a trashed object costs about two subrequests (delete batch +
 * v1 thumbnail GC) and the paid plan allows 10,000 per invocation.
 */
import type {
  TrashItem as TrashListItem,
  TrashRestoreResult,
} from "@shared/api/trash"
import { R2_KEYS } from "@shared/constants"
import { isWithinRoot } from "@shared/paths"
import { mapLimit } from "../../core/concurrency"
import {
  isDirectoryMarker,
  isValidThumbnailDigest,
  Storage,
  thumbnailRefKey,
} from "../../core/storage"
import type { Env } from "../../env"
import { registerMaintenance } from "../../scheduled"
import {
  listTrashObjects,
  listTrashTop,
  readRecord,
  recordIsDir,
  summaryFromMetadata,
  TRASH_ID_RE,
  trashIdTime,
  trashObjectPrefix,
  trashRecordKey,
  writeRecord,
  type TrashRecord,
  type TrashSummary,
} from "./records"

const DAY_MS = 86_400_000
export const DEFAULT_RETENTION_DAYS = 30
/** Records purged per pass (legacy PURGE_BATCH_MAX). */
export const PURGE_BATCH_MAX = 200
/** Trashed objects removed per request / per cron task. */
const REQUEST_OBJECT_BUDGET = 2000
const CRON_OBJECT_BUDGET = 3000
/** An interrupted move older than this is finished by the cron. */
export const STALE_MOVE_MS = 60 * 60 * 1000

interface Budget {
  remaining: number
}

/** `TRASH_RETENTION_DAYS`: default 30, `-1` (any negative) disables purging, `0` expires everything. */
export function retentionDays(env: Env): number {
  const raw = env.TRASH_RETENTION_DAYS
  if (raw === undefined || raw.trim() === "") return DEFAULT_RETENTION_DAYS
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : DEFAULT_RETENTION_DAYS
}

/**
 * Remove objects whose content now lives elsewhere (moved into or restored out of the trash): their
 * v1 thumbnail refs are dropped directly — the other copy holds its own ref, so no GC check is needed.
 */
export async function deleteMovedObjects(
  storage: Storage,
  objects: readonly R2Object[]
): Promise<void> {
  if (objects.length === 0) return
  const refs: string[] = []
  for (const object of objects) {
    const digest = object.customMetadata?.thumbnail
    if (isValidThumbnailDigest(digest))
      refs.push(thumbnailRefKey(digest, object.key))
  }
  await storage.deleteKeys([...objects.map((object) => object.key), ...refs])
}

/** Permanently delete trashed objects under `prefix` (v1 thumbnails are collected), within budget. */
async function purgeObjects(
  storage: Storage,
  prefix: string,
  budget: Budget
): Promise<boolean> {
  for (;;) {
    if (budget.remaining <= 0) return false
    const batch = await listTrashObjects(
      storage.bucket,
      prefix,
      Math.min(1000, budget.remaining)
    )
    if (batch.length === 0) return true
    await storage.deleteObjects(batch)
    budget.remaining -= batch.length
  }
}

/**
 * Permanently delete one entry. `recordFirst`: the entry vanishes from listings immediately and
 * leftover copies become orphans for the cron; otherwise the record goes last so an interrupted
 * purge is simply retried.
 */
async function purgeEntry(
  storage: Storage,
  id: string,
  budget: Budget,
  recordFirst: boolean
): Promise<boolean> {
  if (recordFirst) await storage.bucket.delete(trashRecordKey(id))
  const done = await purgeObjects(storage, trashObjectPrefix(id), budget)
  if (done && !recordFirst) await storage.bucket.delete(trashRecordKey(id))
  return done
}

/** Older records do not say whether they are a folder; one lone zero-byte copy may be a folder marker. */
async function resolveIsDir(
  bucket: R2Bucket,
  record: TrashRecord
): Promise<boolean> {
  const known = recordIsDir(record)
  if (known !== null) return known
  const copy = await bucket.head(record.items[0]!.target)
  return copy !== null && isDirectoryMarker(copy)
}

async function summarize(
  bucket: R2Bucket,
  id: string,
  meta: Record<string, string> | undefined
): Promise<TrashSummary | null> {
  const summary = summaryFromMetadata(meta)
  if (summary && summary.isDir !== null) return summary
  const read = await readRecord(bucket, id)
  if (!read.ok) return summary ? { ...summary, isDir: false } : null
  const { record } = read
  return {
    originalKey: record.originalKey,
    name: record.name,
    deletedAt: record.deletedAt,
    size: record.size,
    pending: record.state === "moving",
    isDir: await resolveIsDir(bucket, record),
  }
}

function deletionTime(id: string, summary: TrashSummary): number {
  const parsed = Date.parse(summary.deletedAt)
  return Number.isFinite(parsed) ? parsed : (trashIdTime(id) ?? Number.NaN)
}

export interface TrashListing {
  items: TrashListItem[]
  /** Ids past the retention period (left out of `items`; purge them with `purgeTrashEntries`). */
  expired: string[]
}

/** The trash, oldest first. Corrupt records are skipped, never a 500. */
export async function listTrash(
  env: Env,
  options: { root?: string | null; now?: number } = {}
): Promise<TrashListing> {
  const { records } = await listTrashTop(env.BUCKET)
  const days = retentionDays(env)
  const cutoff =
    days < 0
      ? Number.NEGATIVE_INFINITY
      : (options.now ?? Date.now()) - days * DAY_MS
  const expired: string[] = []
  const rows = await mapLimit(records, 6, async ({ id, object }) => {
    const summary = await summarize(env.BUCKET, id, object.customMetadata)
    if (!summary) return null
    if (deletionTime(id, summary) <= cutoff) {
      expired.push(id)
      return null
    }
    if (options.root && !isWithinRoot(summary.originalKey, options.root))
      return null
    const item: TrashListItem = {
      trashKey: id,
      originalKey: summary.originalKey,
      name: summary.name,
      deletedAt: summary.deletedAt,
      size: summary.size,
    }
    if (summary.pending) item.pending = true
    if (summary.isDir) item.isDir = true
    return item
  })
  return {
    items: rows.filter((row): row is TrashListItem => row !== null),
    expired,
  }
}

/** Permanently delete the given (expired) entries, record last, within one request's budget. */
export async function purgeTrashEntries(
  env: Env,
  ids: readonly string[],
  maxObjects = REQUEST_OBJECT_BUDGET
): Promise<number> {
  const storage = new Storage(env.BUCKET)
  const budget: Budget = { remaining: maxObjects }
  let purged = 0
  for (const id of ids.slice(0, PURGE_BATCH_MAX)) {
    if (!TRASH_ID_RE.test(id)) continue
    if (!(await purgeEntry(storage, id, budget, false))) break
    purged++
  }
  return purged
}

/** Retention pass (lazy from GET /api/trash, and the cron). Returns the number of entries purged. */
export async function purgeExpiredTrash(
  env: Env,
  options: { now?: number; maxObjects?: number } = {}
): Promise<number> {
  if (retentionDays(env) < 0) return 0
  const { expired } = await listTrash(env, { now: options.now })
  return purgeTrashEntries(
    env,
    expired,
    options.maxObjects ?? REQUEST_OBJECT_BUDGET
  )
}

async function restoreOne(
  storage: Storage,
  trashKey: string,
  root: string | null
): Promise<TrashRestoreResult> {
  if (!TRASH_ID_RE.test(trashKey))
    return { trashKey, status: "error", message: "回收站项目不存在" }
  const read = await readRecord(storage.bucket, trashKey)
  if (!read.ok) {
    return {
      trashKey,
      status: "error",
      message:
        read.reason === "missing" ? "回收站项目不存在" : "回收站项目损坏",
    }
  }
  const { record } = read
  // Outside a token's root the entry does not exist for it (as in GET /api/trash): same answer.
  if (root && !isWithinRoot(record.originalKey, root)) {
    return { trashKey, status: "error", message: "回收站项目不存在" }
  }
  const pending = record.state === "moving"
  if (!pending && (await storage.stat(record.originalKey))) {
    return {
      trashKey,
      status: "conflict",
      message: `目标位置已存在：${record.originalKey}`,
    }
  }

  await mapLimit(record.items, 6, async (item) => {
    // An interrupted move may have left the source in place: keep it, it is the newest copy.
    if (pending && (await storage.head(item.source))) return
    await storage.copyObject(item.target, item.source)
  })
  await storage.ensureParents(record.originalKey)
  if (record.virtualDir && !(await storage.head(record.originalKey))) {
    await storage.putDirectoryMarker(record.originalKey)
  }

  const copies = await listTrashObjects(
    storage.bucket,
    trashObjectPrefix(trashKey),
    Number.POSITIVE_INFINITY
  )
  await deleteMovedObjects(storage, copies)
  await storage.bucket.delete(trashRecordKey(trashKey))
  return { trashKey, status: "restored" }
}

/** `POST /api/trash?action=restore` — one result per key, in order. */
export async function restoreTrash(
  env: Env,
  trashKeys: readonly string[],
  options: { root?: string | null } = {}
): Promise<TrashRestoreResult[]> {
  const storage = new Storage(env.BUCKET)
  const results: TrashRestoreResult[] = []
  for (const trashKey of trashKeys)
    results.push(
      await restoreOne(storage, String(trashKey), options.root ?? null)
    )
  return results
}

async function entryWithinRoot(
  bucket: R2Bucket,
  id: string,
  root: string | null
): Promise<boolean> {
  if (!root) return true
  const head = await bucket.head(trashRecordKey(id))
  const summary = head ? await summarize(bucket, id, head.customMetadata) : null
  return summary !== null && isWithinRoot(summary.originalKey, root)
}

/** `DELETE /api/trash {trashKeys}` — permanently delete entries (unknown ids are ignored). */
export async function deleteTrashEntries(
  env: Env,
  trashKeys: readonly string[],
  options: { root?: string | null } = {}
): Promise<void> {
  const storage = new Storage(env.BUCKET)
  const budget: Budget = { remaining: REQUEST_OBJECT_BUDGET }
  for (const raw of trashKeys) {
    const id = String(raw)
    if (!TRASH_ID_RE.test(id)) continue
    if (!(await entryWithinRoot(env.BUCKET, id, options.root ?? null))) continue
    await purgeEntry(storage, id, budget, true)
  }
}

/** `DELETE /api/trash {all:true}` — everything (a rooted token: everything inside its root). */
export async function emptyTrash(
  env: Env,
  options: { root?: string | null } = {}
): Promise<void> {
  const storage = new Storage(env.BUCKET)
  if (options.root) {
    const { items } = await listTrash(env, { root: options.root })
    await deleteTrashEntries(
      env,
      items.map((item) => item.trashKey),
      options
    )
    return
  }
  const { records } = await listTrashTop(env.BUCKET)
  await storage.deleteKeys(records.map((record) => record.object.key))
  await purgeObjects(storage, R2_KEYS.trash, {
    remaining: REQUEST_OBJECT_BUDGET,
  })
}

/** Finish a move that stopped half-way: every source gets a copy, then the sources go. */
async function finishMove(
  env: Env,
  storage: Storage,
  id: string,
  budget: Budget
): Promise<void> {
  const read = await readRecord(storage.bucket, id)
  if (!read.ok || read.record.state !== "moving") return
  const { record } = read
  const sources: R2Object[] = []
  await mapLimit(record.items, 6, async (item) => {
    const source = await storage.head(item.source)
    if (!source) return
    if (!(await storage.head(item.target)))
      await storage.copyObject(item.source, item.target)
    sources.push(source)
  })
  await deleteMovedObjects(storage, sources)
  budget.remaining -= record.items.length
  delete record.state
  await writeRecord(env, id, record)
}

/** Cron: sweep copies whose record is gone and finish moves interrupted more than an hour ago. */
export async function repairTrash(
  env: Env,
  options: { now?: number; maxObjects?: number } = {}
): Promise<{ orphans: number; finished: number }> {
  const storage = new Storage(env.BUCKET)
  const budget: Budget = { remaining: options.maxObjects ?? CRON_OBJECT_BUDGET }
  const now = options.now ?? Date.now()
  const { records, folders } = await listTrashTop(env.BUCKET)
  const recordIds = new Set(records.map((record) => record.id))

  let orphans = 0
  for (const id of folders) {
    if (recordIds.has(id) || !TRASH_ID_RE.test(id)) continue
    if (!(await purgeObjects(storage, trashObjectPrefix(id), budget))) break
    orphans++
  }

  let finished = 0
  for (const { id, object } of records) {
    if (budget.remaining <= 0) break
    const summary = summaryFromMetadata(object.customMetadata)
    if (summary && !summary.pending) continue
    const started = trashIdTime(id)
    if (started === undefined || now - started < STALE_MOVE_MS) continue
    if (!summary) {
      // Legacy records never had a state; only v2 writes "moving" (always with metadata).
      continue
    }
    await finishMove(env, storage, id, budget)
    finished++
  }
  return { orphans, finished }
}

registerMaintenance({
  name: "trash-retention",
  run: (env) => purgeExpiredTrash(env, { maxObjects: CRON_OBJECT_BUDGET }),
})
registerMaintenance({ name: "trash-repair", run: (env) => repairTrash(env) })
