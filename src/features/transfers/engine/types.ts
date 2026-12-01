/** Shared types of the transfer engine (framework-free; the UI reads `TransferView`s from the store). */

export type TransferKind = "upload" | "download"

export type TransferStatus =
  /** Waiting for a free slot. */
  "queued" | "running" | "paused" | "completed" | "failed" | "canceled"

export const ACTIVE_STATUSES: ReadonlySet<TransferStatus> = new Set([
  "queued",
  "running",
])
export const FINISHED_STATUSES: ReadonlySet<TransferStatus> = new Set([
  "completed",
  "canceled",
])

/**
 * - `single`    one request (uploads below the multipart threshold)
 * - `multipart` create → parts → complete
 * - `browser`   handed to the browser's own downloader (no progress, streams to disk)
 * - `stream`    fetched by us with progress (extension embed mode, no cookie session)
 */
export type TransferMode = "single" | "multipart" | "browser" | "stream"

export interface TransferErrorInfo {
  code: string
  message: string
  status?: number
}

/** Immutable snapshot the UI renders. A new object is published whenever something changed. */
export interface TransferView {
  id: string
  kind: TransferKind
  mode: TransferMode
  /** Display name (file name, or the archive name for zip downloads). */
  name: string
  /** Uploads: final target key once known. Downloads: source key ("" for multi-item archives). */
  key: string
  /** Uploads: destination folder of the file. Downloads: folder the items came from. */
  folder: string
  status: TransferStatus
  /** 0 when unknown (browser downloads). */
  bytesTotal: number
  bytesDone: number
  /** Smoothed bytes per second while running, else 0. */
  speed: number
  /** Seconds left, or null when unknown. */
  eta: number | null
  error?: TransferErrorInfo
  contentType: string
  /** A local `File` is available for an instant preview (`getTransferFile(id)`). */
  hasLocalFile: boolean
  /** Automatic retries spent on the current run. */
  retries: number
  batchId: string
  createdAt: number
  finishedAt?: number
}

export interface TransferSummary {
  /** Running + queued tasks. */
  pending: number
  failed: number
  /** 0..1 across pending tasks, or null when nothing is running. */
  progress: number | null
  /** v2 additions (optional for stub-era consumers). */
  running?: number
  paused?: number
  completed?: number
  /** Every task the panel lists. */
  total?: number
  uploading?: number
  downloading?: number
  /** Bytes per second across running tasks. */
  speed?: number
  /** Seconds until everything pending is done, null when unknown. */
  eta?: number | null
}

/* -------------------------------------------------------------------------------------------- */
/* Transport: the engine's only I/O. The default sends XHRs (upload progress); tests fake it.   */

export interface TransportRequest {
  method: "GET" | "POST" | "PUT" | "DELETE"
  url: string
  headers: Record<string, string>
  body?: Blob | string | null
  signal: AbortSignal
  /** Upload progress of this request in bytes. */
  onProgress?: (loaded: number) => void
}

export interface TransportResponse {
  status: number
  text: string
  header: (name: string) => string | null
}

export type Transport = (
  request: TransportRequest
) => Promise<TransportResponse>
