/**
 * Slice: files. Implements `/api/trash`: GET list (+ lazy retention purge), POST `{keys}` soft delete,
 * POST `?action=restore {trashKeys}`, DELETE `{trashKeys | all}`; and a `registerMaintenance`
 * retention task. Trash records are written FIRST (state "moving") — architecture §3.4.
 * Contract: legacy/functions/api/trash.ts, docs/API.md; add shared/api/trash.ts.
 * Auth: owner or token scope "api" (legacy accepted session + key); requireWritable for mutations.
 */
import { placeholderRouter } from "./placeholder"

export const trashRoutes = placeholderRouter("/api/trash")
