/**
 * Trash service — CONTRACT STUB. Implemented by the files slice (wave 2).
 * Consumers: /api/delete?soft=1 and /api/trash (files slice), WebDAV DELETE (webdav slice),
 * MCP delete / trash_* (wave 3).
 *
 * Storage (docs/architecture.md §3.5, legacy/functions/api/trash.ts):
 *   record  `_$flaredrive$/trash/{id}.json`  { originalKey, name, deletedAt, size, virtualDir, items[{source,target}], state? }
 *   copies  `_$flaredrive$/trash/{id}/…`     id = `${Date.now()}-${uuid}`
 * New records are written FIRST with `state: "moving"` and completed last, so a crash never loses
 * data and stays visible/restorable. Records without `state` are complete (legacy).
 */
import { notImplemented } from "../../core/http"
import type { Env } from "../../env"

export interface SoftDeleteResult {
  /** The deleted key (file key, or directory key without trailing slash). */
  key: string
  /** Trash record id (`trashKey` in the legacy API). */
  trashKey: string
  /** Number of R2 objects moved into the trash. */
  objects: number
}

/**
 * Move files and/or directories into the trash.
 * Throws HttpError: 404 `not_found` for a missing key, 400 `too_many_objects` when a tree exceeds
 * MAX_TREE_OBJECTS (checked before anything is mutated).
 */
export async function softDelete(_env: Env, _keys: string[]): Promise<SoftDeleteResult[]> {
  throw notImplemented("trash.softDelete")
}
