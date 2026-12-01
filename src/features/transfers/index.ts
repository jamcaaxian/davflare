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

/** Opens the native picker (files, or a whole folder) and enqueues the choice. */
export function openUploadPicker(options: {
  folder: string
  directory?: boolean
}): void {
  const input = document.createElement("input")
  input.type = "file"
  input.multiple = true
  if (options.directory) input.webkitdirectory = true
  input.addEventListener("change", () => {
    const files = Array.from(input.files ?? [])
    enqueueUpload({
      folder: options.folder,
      files,
      relativePaths: options.directory
        ? files.map((file) => file.webkitRelativePath)
        : undefined,
    })
  })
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
