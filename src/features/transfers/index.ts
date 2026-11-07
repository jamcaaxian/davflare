import type * as React from "react"
import { toast } from "sonner"

import { translate } from "@/lib/i18n"

/**
 * Transfers feature — public surface.
 *
 * TODO(wave2:transfers): framework-free upload/download engine (lanes, multipart via
 * shared/api/uploads.ts, resume, retry with backoff, byte-aware concurrency, separate download
 * lane) + UI (top-bar indicator, panel, drop overlay). Keep these signatures.
 */

export interface UploadRequest {
  /** Destination folder ("" = root). */
  folder: string
  files: readonly File[]
  /**
   * Paths relative to `folder` for folder uploads/drops (`a/b/c.jpg`); defaults to each file's
   * `webkitRelativePath` or name.
   */
  relativePaths?: readonly string[]
}

/** Queues files for upload. Stub: informs the user. */
export function enqueueUpload(request: UploadRequest): void {
  // TODO(wave2:transfers): push into the transfer engine.
  if (request.files.length > 0) toast(translate("transfers.notReady"))
}

/** Opens the native picker and enqueues the chosen files. */
export function openUploadPicker(options: { folder: string; directory?: boolean }): void {
  const input = document.createElement("input")
  input.type = "file"
  input.multiple = true
  if (options.directory) input.webkitdirectory = true
  input.addEventListener("change", () => {
    const files = Array.from(input.files ?? [])
    enqueueUpload({
      folder: options.folder,
      files,
      relativePaths: options.directory ? files.map((file) => file.webkitRelativePath) : undefined,
    })
  })
  input.click()
}

export interface TransferSummary {
  /** Running + queued tasks. */
  pending: number
  failed: number
  /** 0..1 across pending tasks, or null when nothing is running. */
  progress: number | null
}

const IDLE: TransferSummary = { pending: 0, failed: 0, progress: null }

export function useTransferSummary(): TransferSummary {
  // TODO(wave2:transfers): subscribe to the engine store.
  return IDLE
}

/** Top-bar indicator (progress ring + popover). Stub: hidden when idle. */
export function TransfersIndicator(): React.ReactNode {
  return null
}

/** Mounted once by the shell: transfers panel, global drop overlay, beforeunload guard. */
export function TransfersHost(): React.ReactNode {
  return null
}
