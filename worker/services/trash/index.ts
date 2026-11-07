/**
 * Trash service. `softDelete` is implemented here (WebDAV DELETE and /api/delete?soft=1 need it);
 * the files slice adds list/restore/empty/retention on top of the same record format.
 * Consumers: /api/delete?soft=1 and /api/trash (files slice), WebDAV DELETE (webdav slice),
 * MCP delete / trash_* (wave 3).
 *
 * Storage (docs/architecture.md §3.5, legacy/functions/api/trash.ts):
 *   record  `_$flaredrive$/trash/{id}.json`  { originalKey, name, deletedAt, size, virtualDir, items[{source,target}], state? }
 *   copies  `_$flaredrive$/trash/{id}/…`     id = `${Date.now()}-${uuid}`
 *
 * Crash safety: the record is written FIRST with `state: "moving"`, then objects are copied, then
 * the sources are deleted, then the record is rewritten without `state` (= complete, the legacy
 * shape). An interrupted move therefore never loses data and stays visible and restorable.
 *
 * Thumbnail refs: copies hold refs for their trash paths (Storage.copyObject) and sources release
 * theirs (Storage.deleteObjects), so a v1 thumbnail survives while any copy exists, comes back on
 * restore, and is collected when the trash entry is purged.
 */
import { R2_KEYS } from "@shared/constants"
import { basename, isInternalKey } from "@shared/paths"
import { mapLimit } from "../../core/concurrency"
import { notFound } from "../../core/http"
import { Storage } from "../../core/storage"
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
}

export interface SoftDeleteResult {
  /** The deleted key (file key, or directory key without trailing slash). */
  key: string
  /** Trash record id (`trashKey` in the legacy API). */
  trashKey: string
  /** Number of R2 objects moved into the trash. */
  objects: number
}

export function trashRecordKey(id: string): string {
  return `${R2_KEYS.trash}${id}.json`
}

export function trashObjectPrefix(id: string): string {
  return `${R2_KEYS.trash}${id}/`
}

export function createTrashId(now = Date.now()): string {
  return `${now}-${crypto.randomUUID().replaceAll("-", "")}`
}

async function writeRecord(env: Env, id: string, record: TrashRecord): Promise<void> {
  await env.BUCKET.put(trashRecordKey(id), JSON.stringify(record), {
    httpMetadata: { contentType: "application/json" },
  })
}

interface Plan {
  key: string
  head: R2Object | null
  descendants: R2Object[]
  virtualDir: boolean
}

/**
 * Move files and/or directories into the trash.
 * Every key is validated (and every tree counted) before anything is mutated.
 * Throws HttpError: 404 `not_found` for a missing or internal key, 400 `too_many_objects` when a tree
 * exceeds MAX_TREE_OBJECTS.
 */
export async function softDelete(env: Env, keys: string[]): Promise<SoftDeleteResult[]> {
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
      plans.push({ key, head: stat.object, descendants: [], virtualDir: false })
    } else {
      plans.push({
        key,
        head: stat.marker ?? null,
        descendants: await storage.collectTree(key),
        virtualDir: !stat.marker,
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
      items,
      state: "moving",
    }
    await writeRecord(env, id, record)
    await mapLimit(items, 6, (item) => storage.copyObject(item.source, item.target))
    await storage.deleteObjects(sources)
    delete record.state
    await writeRecord(env, id, record)
    results.push({ key: plan.key, trashKey: id, objects: items.length })
  }
  return results
}
