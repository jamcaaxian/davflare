/**
 * `/api/trash` (legacy contract: shared/api/trash.ts, legacy/functions/api/trash.ts).
 *
 *   GET                                   → TrashItem[] (expired entries are purged in the background)
 *   POST    { keys }                      → { results: [{ key, id }] }   soft delete (missing keys skipped)
 *   POST    ?action=restore { trashKeys } → TrashRestoreResult[]
 *   DELETE  { trashKeys } | { all: true } → 204
 *
 * Auth: owner or a token with scope "api"; mutations need a writable principal. A rooted token only
 * sees and touches entries whose original key is inside its root.
 */
import type {
  TrashMoveResult,
  TrashSoftDeleteResponse,
} from "@shared/api/trash"
import { normalizeKey } from "@shared/paths"
import {
  assertWithinRoot,
  principalRoot,
  requireScope,
  requireWritable,
} from "../core/auth"
import { badRequest, json, noContent } from "../core/http"
import { Storage } from "../core/storage"
import { isRecord, readJson } from "../core/validate"
import { createRouter } from "../hono"
import { runInBackground } from "../middleware"
import {
  deleteTrashEntries,
  emptyTrash,
  listTrash,
  purgeTrashEntries,
  restoreTrash,
  softDelete,
} from "../services/trash"

export const trashRoutes = createRouter()

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : []
}

trashRoutes.get("/", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  const { items, expired } = await listTrash(c.env, {
    root: principalRoot(principal),
  })
  if (expired.length > 0) runInBackground(c, purgeTrashEntries(c.env, expired))
  return json(items)
})

trashRoutes.post("/", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  requireWritable(principal)
  const body = await readJson(c.req.raw)
  const root = principalRoot(principal)

  if (new URL(c.req.url).searchParams.get("action") === "restore") {
    const trashKeys = isRecord(body) ? stringList(body.trashKeys) : []
    return json(await restoreTrash(c.env, trashKeys, { root }))
  }

  const keys = isRecord(body) ? stringList(body.keys) : []
  if (keys.length === 0) throw badRequest()
  // Legacy skipped missing and internal keys instead of failing the whole request.
  const storage = new Storage(c.env.BUCKET)
  const existing: string[] = []
  for (const raw of keys) {
    const result = normalizeKey(raw)
    if (!result.ok) continue
    assertWithinRoot(principal, result.key)
    if (await storage.stat(result.key)) existing.push(result.key)
  }
  const moved = existing.length > 0 ? await softDelete(c.env, existing) : []
  const results: TrashMoveResult[] = moved.map((item) => ({
    key: item.key,
    id: item.trashKey,
  }))
  const response: TrashSoftDeleteResponse = { results }
  return json(response)
})

trashRoutes.delete("/", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  requireWritable(principal)
  const body = await readJson(c.req.raw)
  const root = principalRoot(principal)
  if (isRecord(body) && body.all === true) await emptyTrash(c.env, { root })
  else
    await deleteTrashEntries(
      c.env,
      isRecord(body) ? stringList(body.trashKeys) : [],
      { root }
    )
  return noContent()
})
