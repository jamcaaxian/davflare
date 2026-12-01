import { createStore, type StoreApi } from "zustand/vanilla"

import type { ConflictDecision, UploadConflict } from "./plan"
import { estimateSeconds } from "./speed"
import type { TransferSummary, TransferView } from "./types"

/** A conflict waiting for the user (the dialog resolves it). */
export interface PendingConflict {
  conflict: UploadConflict
  /** Destination folder ("" = root). */
  folder: string
  /** Conflicts left after this one. */
  remaining: number
  resolve: (decision: ConflictDecision | null) => void
}

export interface TransfersState {
  /** Task ids in creation order. */
  order: readonly string[]
  /** Snapshots; an unchanged task keeps its object so rows can subscribe by id cheaply. */
  tasks: Readonly<Record<string, TransferView>>
  summary: TransferSummary
  panelOpen: boolean
  /** Panel shows the summary only. */
  collapsed: boolean
  conflict: PendingConflict | null
}

export type TransfersStore = StoreApi<TransfersState>

export const EMPTY_SUMMARY: TransferSummary = {
  pending: 0,
  failed: 0,
  progress: null,
  running: 0,
  paused: 0,
  completed: 0,
  total: 0,
  uploading: 0,
  downloading: 0,
  speed: 0,
  eta: null,
}

export function createTransfersStore(): TransfersStore {
  return createStore<TransfersState>()(() => ({
    order: [],
    tasks: {},
    summary: EMPTY_SUMMARY,
    panelOpen: false,
    collapsed: false,
    conflict: null,
  }))
}

/**
 * Progress spans every task of the batches that still have work, so a batch's bar only moves
 * forward as its files finish (a pending-only ratio would jump back after each completion).
 */
export function computeSummary(
  order: readonly string[],
  tasks: Readonly<Record<string, TransferView>>
): TransferSummary {
  let pending = 0
  let running = 0
  let paused = 0
  let failed = 0
  let completed = 0
  let uploading = 0
  let downloading = 0
  let speed = 0
  const activeBatches = new Set<string>()

  for (const id of order) {
    const task = tasks[id]
    if (!task) continue
    switch (task.status) {
      case "queued":
      case "running":
        pending++
        if (task.status === "running") running++
        if (task.kind === "upload") uploading++
        else downloading++
        speed += task.speed
        activeBatches.add(task.batchId)
        break
      case "paused":
        paused++
        break
      case "failed":
        failed++
        break
      case "completed":
        completed++
        break
      case "canceled":
        break
    }
  }

  let total = 0
  let done = 0
  let unknownSize = false
  if (activeBatches.size > 0) {
    for (const id of order) {
      const task = tasks[id]
      if (
        !task ||
        !activeBatches.has(task.batchId) ||
        task.status === "canceled"
      )
        continue
      if (task.bytesTotal > 0) {
        total += task.bytesTotal
        done += Math.min(task.bytesDone, task.bytesTotal)
      } else if (task.status !== "completed") {
        unknownSize = true
      }
    }
  }

  const progress =
    pending === 0 ? null : total > 0 ? Math.min(1, done / total) : 0
  const eta =
    pending === 0 || unknownSize ? null : estimateSeconds(total - done, speed)

  return {
    pending,
    failed,
    progress,
    running,
    paused,
    completed,
    total: order.length,
    uploading,
    downloading,
    speed,
    eta,
  }
}

export function sameSummary(a: TransferSummary, b: TransferSummary): boolean {
  return (
    a.pending === b.pending &&
    a.failed === b.failed &&
    a.progress === b.progress &&
    a.running === b.running &&
    a.paused === b.paused &&
    a.completed === b.completed &&
    a.total === b.total &&
    a.uploading === b.uploading &&
    a.downloading === b.downloading &&
    a.speed === b.speed &&
    a.eta === b.eta
  )
}

export function sameView(a: TransferView, b: TransferView): boolean {
  return (
    a.status === b.status &&
    a.bytesDone === b.bytesDone &&
    a.bytesTotal === b.bytesTotal &&
    a.speed === b.speed &&
    a.eta === b.eta &&
    a.key === b.key &&
    a.name === b.name &&
    a.retries === b.retries &&
    a.error?.message === b.error?.message &&
    a.finishedAt === b.finishedAt
  )
}
