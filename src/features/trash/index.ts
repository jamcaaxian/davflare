/**
 * Trash — public surface. The page lives at `/trash` (lazy route). Deleting from the file browser
 * invalidates `trashQueryKey` and offers Undo itself (files/model/operations.ts).
 * Contract: shared/api/trash.ts.
 */
export { trashQueryKey, trashQueryOptions } from "./api"
