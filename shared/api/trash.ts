/**
 * Trash — `/api/trash` (legacy contract: legacy/functions/api/trash.ts, docs/API.md).
 *
 *   GET                                   → TrashItem[]            (bare array; lazy retention purge first)
 *   POST    { keys }                      → { results: TrashMoveResult[] }   soft delete
 *   POST    ?action=restore { trashKeys } → TrashRestoreResult[]   (bare array, legacy)
 *   DELETE  { trashKeys } | { all: true } → 204
 *
 * `/api/delete?path=…&soft=1` (files) moves into the same trash.
 * Auth: owner (session/Basic) or a token with scope "api"; mutations need a writable principal.
 */

export interface TrashItem {
  /** Record id; pass it to restore / delete. */
  trashKey: string
  originalKey: string
  name: string
  /** ISO timestamp. */
  deletedAt: string
  /** Total bytes moved. */
  size: number
  /** v2: true while the move is still running (or was interrupted); the item is restorable. */
  pending?: boolean
  /** v2: the entry is a deleted folder (inferred from the record for entries written by older versions). */
  isDir?: boolean
}

export interface TrashSoftDeleteRequest {
  keys: string[]
}

export interface TrashMoveResult {
  key: string
  /** The trash record id (legacy field name). */
  id: string
}

export interface TrashSoftDeleteResponse {
  results: TrashMoveResult[]
}

export interface TrashRestoreRequest {
  trashKeys: string[]
}

export type TrashRestoreStatus = "restored" | "conflict" | "error"

export interface TrashRestoreResult {
  trashKey: string
  status: TrashRestoreStatus
  message?: string
}

export type TrashRestoreResponse = TrashRestoreResult[]

export type TrashDeleteRequest = { trashKeys: string[] } | { all: true }
