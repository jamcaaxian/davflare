/**
 * Trash service.
 * Consumers: /api/delete?soft=1 and /api/trash (files slice), WebDAV DELETE (webdav slice),
 * MCP delete / trash_* (wave 3).
 *
 *   softDelete            move keys into the trash (this file)
 *   listTrash / restoreTrash / deleteTrashEntries / emptyTrash / purgeExpiredTrash / repairTrash
 *                         manage.ts (retention + repair also run from the daily cron)
 *
 * Record format: ./records.ts (legacy-compatible, docs/architecture.md §3.5).
 *
 * Crash safety: the record is written FIRST with `state: "moving"`, then objects are copied, then
 * the sources are deleted, then the record is rewritten without `state` (= complete, the legacy
 * shape). An interrupted move therefore never loses data and stays visible and restorable; the cron
 * finishes moves that stayed interrupted.
 *
 * Thumbnail refs: copies hold refs for their trash paths (Storage.copyObject) and sources release
 * theirs (Storage.deleteObjects), so a v1 thumbnail survives while any copy exists, comes back on
 * restore, and is collected when the trash entry is purged.
 */
import { basename, isInternalKey } from "@shared/paths"
import { mapLimit } from "../../core/concurrency"
import { notFound } from "../../core/http"
import { Storage } from "../../core/storage"
import type { Env } from "../../env"
import { deleteMovedObjects } from "./manage"
import {
  createTrashId,
  trashObjectPrefix,
  writeRecord,
  type TrashItem,
  type TrashRecord,
} from "./records"

export {
  createTrashId,
  trashIdTime,
  trashObjectPrefix,
  trashRecordKey,
  type TrashItem,
  type TrashRecord,
} from "./records"
export {
  deleteTrashEntries,
  emptyTrash,
  listTrash,
  purgeExpiredTrash,
  purgeTrashEntries,
  repairTrash,
  restoreTrash,
  retentionDays,
} from "./manage"

export interface SoftDeleteResult {
  /** The deleted key (file key, or directory key without trailing slash). */
  key: string
  /** Trash record id (`trashKey` in the legacy API). */
  trashKey: string
  /** Number of R2 objects moved into the trash. */
  objects: number
}

interface Plan {
  key: string
  head: R2Object | null
  descendants: R2Object[]
  virtualDir: boolean
  isDir: boolean
}

/**
 * Move files and/or directories into the trash.
 * Every key is validated (and every tree counted) before anything is mutated.
 * Throws HttpError: 404 `not_found` for a missing or internal key, 400 `too_many_objects` when a tree
 * exceeds MAX_TREE_OBJECTS.
 */
export async function softDelete(
  env: Env,
  keys: string[]
): Promise<SoftDeleteResult[]> {
  const storage = new Storage(env.BUCKET)
  const plans: Plan[] = []
  const seen = new Set<string>()
  for (const raw of keys) {
    const key = String(raw).replace(/\/+$/, "")
    if (!key || isInternalKey(key)) throw notFound()
    if (seen.has(key)) continue
    seen.add(key)
    const stat = await storage.stat(key)
    if (!stat) throw notFound()
    if (stat.kind === "file") {
      plans.push({
        key,
        head: stat.object,
        descendants: [],
        virtualDir: false,
        isDir: false,
      })
    } else {
      plans.push({
        key,
        head: stat.marker ?? null,
        descendants: await storage.collectTree(key),
        virtualDir: !stat.marker,
        isDir: true,
      })
    }
  }

  const results: SoftDeleteResult[] = []
  for (const plan of plans) {
    const id = createTrashId()
    const prefix = trashObjectPrefix(id)
    const sources = [...(plan.head ? [plan.head] : []), ...plan.descendants]
    const items: TrashItem[] = sources.map((object) => ({
      source: object.key,
      target:
        object.key === plan.key
          ? `${prefix}${basename(plan.key)}`
          : `${prefix}${object.key.slice(plan.key.length + 1)}`,
    }))
    const record: TrashRecord = {
      originalKey: plan.key,
      name: basename(plan.key),
      deletedAt: new Date().toISOString(),
      size: sources.reduce((total, object) => total + object.size, 0),
      virtualDir: plan.virtualDir,
      isDir: plan.isDir,
      items,
      state: "moving",
    }
    await writeRecord(env, id, record)
    await mapLimit(items, 6, (item) =>
      storage.copyObject(item.source, item.target)
    )
    // The copies hold their own thumbnail refs, so the sources' refs go without a GC pass.
    await deleteMovedObjects(storage, sources)
    delete record.state
    await writeRecord(env, id, record)
    results.push({ key: plan.key, trashKey: id, objects: items.length })
  }
  return results
}
