import { toast } from "sonner"

import { isApiError } from "@/lib/api"
import { translate } from "@/lib/i18n"

import type { TransferSummary } from "./engine/types"
import { transferEngine, useTransfersState } from "./transfers"

/**
 * Transfers feature — public surface.
 *
 * Uploads run through a framework-free engine (./engine): a request pool limited by requests and
 * bytes in flight, single uploads below the multipart threshold, resumable multipart above it,
 * jittered retries, pause/resume/cancel, and one conflict question per name. Downloads are handed
 * to the browser's own downloader (cookie session) and listed in the same panel.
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

/** Queues files for upload (asks about name conflicts first). Never throws. */
export function enqueueUpload(request: UploadRequest): void {
  if (request.files.length === 0) return
  void transferEngine
    .enqueueUploads(request)
    .then((batch) => {
      if (batch && batch.total === 0 && batch.skipped > 0) {
        toast(translate("transfers.toastSkipped", { count: batch.skipped }))
      }
    })
    .catch((error: unknown) => {
      toast.error(
        isApiError(error) ? error.message : translate("transfers.errorUnknown")
      )
    })
}

/** The picker input waiting for the user's choice (kept reachable, see below). */
let openPicker: HTMLInputElement | null = null

/**
 * Opens the native picker (files, or a whole folder) and enqueues the choice.
 *
 * The input stays in the document until the picker reports back: a detached input is only reachable
 * from its own listener, so Chrome can garbage-collect it while the user browses the picker, and the
 * chosen files are then silently dropped (the upload never starts).
 */
export function openUploadPicker(options: {
  folder: string
  directory?: boolean
}): void {
  openPicker?.remove()
  const input = document.createElement("input")
  input.type = "file"
  input.multiple = true
  if (options.directory) input.webkitdirectory = true
  input.tabIndex = -1
  input.setAttribute("aria-hidden", "true")
  input.style.cssText =
    "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none"
  const settle = () => {
    input.remove()
    if (openPicker === input) openPicker = null
  }
  input.addEventListener(
    "change",
    () => {
      const files = Array.from(input.files ?? [])
      settle()
      enqueueUpload({
        folder: options.folder,
        files,
        relativePaths: options.directory
          ? files.map((file) => file.webkitRelativePath)
          : undefined,
      })
    },
    { once: true }
  )
  input.addEventListener("cancel", settle, { once: true })
  document.body.append(input)
  openPicker = input
  input.click()
}

export type { TransferSummary }

export function useTransferSummary(): TransferSummary {
  return useTransfersState((state) => state.summary)
}

export const pauseAllTransfers = () => transferEngine.pauseAll()
export const resumeAllTransfers = () => transferEngine.resumeAll()

export { openTransfersPanel } from "./transfers"
export {
  downloadArchive,
  downloadFile,
  downloadFolder,
  downloadItems,
  type ArchiveDownload,
  type DownloadTarget,
} from "./downloads"
export { TransfersIndicator } from "./components/TransfersIndicator"
export { TransfersHost } from "./components/TransfersHost"
export { TransfersProgressRing } from "./components/ProgressRing"
