/**
 * The transfer engine: framework-free, one instance per app (see ../transfers.ts).
 *
 * - Upload lane: files run through a FIFO task queue (`maxActiveUploads` at once); every HTTP
 *   request then takes a slot in the shared `RequestPool` (requests AND bytes in flight), so small
 *   photos and 50 MB parts share the line fairly.
 * - Files below the multipart threshold go in one `POST /api/upload`; larger ones use the 3-step
 *   multipart API with up to `partConcurrency` parts in flight. Finished parts survive pauses,
 *   failures and (via the resume store) page reloads.
 * - Transient failures (network, 408/429/5xx) retry with jittered exponential backoff and honour
 *   `Retry-After`; while the browser is offline nothing is attempted and no retry is spent.
 * - A 401 pauses everything (the session expired); after signing in, "resume all" continues.
 * - Progress lives in mutable records and is published to the store at most every
 *   `flushIntervalMs`, so a thousand uploads do not re-render the UI a thousand times a second.
 */
import type {
  MultipartCompleteResponse,
  MultipartCreateResponse,
  MultipartPartResponse,
  UploadResponse,
} from "@shared/api"
import {
  MTIME_HEADER,
  MULTIPART_MAX_PARTS,
  WEB_MULTIPART_THRESHOLD,
  WEB_UPLOAD_PART_BYTES,
} from "@shared/constants"
import { basename, parentKey } from "@shared/paths"

import {
  errorFromResponse,
  isUploadGone,
  toErrorInfo,
  TransferHttpError,
} from "./errors"
import {
  applyConflictDecisions,
  detectConflicts,
  isNested,
  planUploads,
  topName,
  type ConflictChoice,
  type ConflictDecision,
  type ConflictResolver,
  type EntryKind,
} from "./plan"
import { abortError, isAbortError, RequestPool } from "./pool"
import { fingerprint, type ResumeStore } from "./resume-store"
import { backoffDelay, isRetryableStatus, MAX_ATTEMPTS } from "./retry"
import { estimateSeconds, SpeedMeter } from "./speed"
import {
  computeSummary,
  sameSummary,
  sameView,
  type TransfersStore,
} from "./store"
import type {
  TransferErrorInfo,
  TransferStatus,
  TransferView,
  Transport,
  TransportRequest,
  TransportResponse,
} from "./types"

const MiB = 1024 * 1024

export interface EngineOptions {
  /** Requests in flight across all transfers. */
  maxRequests: number
  /** Request bytes in flight across all transfers. */
  maxBytes: number
  /** Files being worked on at once (their requests still queue for pool slots). */
  maxActiveUploads: number
  /** Parts of one file in flight at once. */
  partConcurrency: number
  /** Files at or above this size use multipart. */
  multipartThreshold: number
  partSize: number
  /** UI publish interval. */
  flushIntervalMs: number
}

export const DEFAULT_ENGINE_OPTIONS: EngineOptions = {
  maxRequests: 6,
  maxBytes: 128 * MiB,
  maxActiveUploads: 8,
  partConcurrency: 3,
  multipartThreshold: WEB_MULTIPART_THRESHOLD,
  partSize: WEB_UPLOAD_PART_BYTES,
  flushIntervalMs: 125,
}

export type QueryParams = Record<string, string | number | boolean | undefined>

export interface EngineDeps {
  transport: Transport
  /** Absolute/relative URL for an API path and query (`apiUrl`). */
  url: (path: string, query?: QueryParams) => string
  /** Extra headers for every request (embed mode adds Authorization). */
  headers: () => Record<string, string>
  /** Names already in a folder, for conflict detection. Errors count as "empty". */
  listChildren: (folder: string) => Promise<ReadonlyMap<string, EntryKind>>
  /** ETag lookup when an upload response does not carry one. */
  statEtag: (key: string) => Promise<string | null>
  resumeStore: ResumeStore
  /** Asks the user about a name conflict; absent ⇒ keep both. */
  resolveConflict?: ConflictResolver
  now: () => number
  random: () => number
  sleep: (ms: number, signal: AbortSignal) => Promise<void>
  isOnline: () => boolean
}

export interface UploadRequestInput {
  /** Destination folder ("" = root). */
  folder: string
  files: readonly File[]
  relativePaths?: readonly (string | undefined)[]
}

export interface UploadBatch {
  id: string
  folder: string
  /** Files that were queued. */
  total: number
  completed: number
  failed: number
  canceled: number
  /** Files dropped by "skip" decisions or unusable paths. */
  skipped: number
  settled: boolean
  createdAt: number
}

export type EngineEvent =
  | { type: "batch-started"; batch: Readonly<UploadBatch> }
  | { type: "batch-settled"; batch: Readonly<UploadBatch> }
  | {
      type: "uploaded"
      id: string
      batchId: string
      key: string
      size: number
      etag: string | null
      file: File
    }
  | { type: "failed"; id: string; name: string; error: TransferErrorInfo }
  | { type: "session-expired" }

export interface DownloadInit {
  name: string
  /** Source key ("" for multi-item archives). */
  key: string
  folder: string
  mode: "browser" | "stream"
  bytesTotal?: number
  contentType?: string
}

export interface DownloadHandle {
  id: string
  /** Aborted when the user cancels the download. */
  signal: AbortSignal
  progress: (done: number, total?: number) => void
  complete: () => void
  fail: (error: unknown) => void
}

interface MultipartState {
  uploadId: string
  key: string
  partSize: number
  parts: Map<number, string>
  /** Restored from the resume store (the server may have dropped it). */
  restored: boolean
}

interface BaseRecord {
  id: string
  batchId: string
  status: TransferStatus
  error?: TransferErrorInfo
  retries: number
  /** Committed bytes (finished requests / parts). */
  doneBytes: number
  /** Bytes sent by requests in flight, by slot (0 = single request, else part number). */
  inflight: Map<number, number>
  controller: AbortController | null
  meter: SpeedMeter
  speed: number
  createdAt: number
  finishedAt?: number
}

interface UploadRecord extends BaseRecord {
  kind: "upload"
  file: File
  /** Planned key; becomes the stored key once the server answers (uniquified names). */
  key: string
  fingerprint: string
  overwrite: boolean
  mode: "single" | "multipart"
  multipart: MultipartState | null
  etag: string | null
}

interface DownloadRecord extends BaseRecord {
  kind: "download"
  name: string
  key: string
  folder: string
  mode: "browser" | "stream"
  bytesTotal: number
  contentType: string
}

type TaskRecord = UploadRecord | DownloadRecord

function parseJson<T>(text: string): T | null {
  try {
    return text ? (JSON.parse(text) as T) : null
  } catch {
    return null
  }
}

const TERMINAL: ReadonlySet<TransferStatus> = new Set(["completed", "canceled"])

export class TransferEngine {
  readonly store: TransfersStore
  private deps: EngineDeps
  private readonly options: EngineOptions
  private readonly pool: RequestPool
  private readonly records = new Map<string, TaskRecord>()
  private readonly batches = new Map<string, UploadBatch>()
  private queue: string[] = []
  private readonly active = new Set<string>()
  private readonly streaming = new Set<string>()
  private readonly dirty = new Set<string>()
  private orderDirty = false
  private flushTimer: ReturnType<typeof setTimeout> | null = null
  private ticker: ReturnType<typeof setInterval> | null = null
  private readonly listeners = new Set<(event: EngineEvent) => void>()
  private online: boolean
  private readonly onlineWaiters = new Set<() => void>()
  private sequence = 0

  constructor(
    store: TransfersStore,
    deps: EngineDeps,
    options: Partial<EngineOptions> = {}
  ) {
    this.store = store
    this.deps = deps
    this.options = { ...DEFAULT_ENGINE_OPTIONS, ...options }
    this.pool = new RequestPool({
      maxRequests: this.options.maxRequests,
      maxBytes: this.options.maxBytes,
    })
    this.online = deps.isOnline()
    this.pool.setHeld(!this.online)
  }

  /* ---------------------------------------------------------------------------------------- */
  /* Wiring                                                                                    */

  setDeps(partial: Partial<EngineDeps>): void {
    this.deps = { ...this.deps, ...partial }
  }

  on(listener: (event: EngineEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(event: EngineEvent): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(event)
      } catch (error) {
        console.error("[transfers] listener failed", error)
      }
    }
  }

  setOnline(online: boolean): void {
    this.online = online
    this.pool.setHeld(!online)
    if (online) for (const wake of [...this.onlineWaiters]) wake()
  }

  /** The local file behind an upload (for previews), while the task is listed. */
  getFile(id: string): File | undefined {
    const record = this.records.get(id)
    return record?.kind === "upload" ? record.file : undefined
  }

  /* ---------------------------------------------------------------------------------------- */
  /* Uploads                                                                                   */

  /** Plans, settles name conflicts (asking the user once per name), then queues. */
  async enqueueUploads(input: UploadRequestInput): Promise<UploadBatch | null> {
    const folder = input.folder.replace(/^\/+|\/+$/g, "")
    const { planned, rejected } = planUploads(
      folder,
      input.files,
      input.relativePaths
    )
    if (planned.length === 0) return null

    const existing = await this.existingEntries(folder)
    const conflicts = detectConflicts(planned, existing)
    const decisions = new Map<string, ConflictChoice>()
    let forAll: ConflictChoice | null = null
    for (let index = 0; index < conflicts.length; index++) {
      const conflict = conflicts[index]
      if (forAll) {
        decisions.set(conflict.name, forAll)
        continue
      }
      const decision: ConflictDecision | null = this.deps.resolveConflict
        ? await this.deps.resolveConflict(
            conflict,
            conflicts.length - index - 1,
            folder
          )
        : { choice: "keepBoth", applyToAll: true }
      if (!decision) return null
      decisions.set(conflict.name, decision.choice)
      if (decision.applyToAll) forAll = decision.choice
    }

    const uploads = applyConflictDecisions(
      folder,
      planned,
      conflicts,
      decisions,
      existing
    )
    const batch: UploadBatch = {
      id: this.nextId(),
      folder,
      total: uploads.length,
      completed: 0,
      failed: 0,
      canceled: 0,
      skipped: planned.length - uploads.length + rejected.length,
      settled: uploads.length === 0,
      createdAt: this.deps.now(),
    }
    if (uploads.length === 0) return batch

    this.batches.set(batch.id, batch)
    for (const upload of uploads) {
      const id = this.nextId()
      const record: UploadRecord = {
        kind: "upload",
        id,
        batchId: batch.id,
        file: upload.file,
        key: upload.key,
        fingerprint: fingerprint(upload.key, upload.file),
        overwrite: upload.overwrite,
        mode:
          upload.file.size >= this.options.multipartThreshold
            ? "multipart"
            : "single",
        multipart: null,
        etag: null,
        status: "queued",
        retries: 0,
        doneBytes: 0,
        inflight: new Map(),
        controller: null,
        meter: new SpeedMeter(),
        speed: 0,
        createdAt: this.deps.now(),
      }
      this.records.set(id, record)
      this.queue.push(id)
      this.dirty.add(id)
    }
    this.orderDirty = true
    this.emit({ type: "batch-started", batch })
    this.scheduleFlush()
    this.pump()
    return batch
  }

  /** Children of `folder` plus uploads still on their way there (both count as taken). */
  private async existingEntries(
    folder: string
  ): Promise<Map<string, EntryKind>> {
    let entries: Map<string, EntryKind>
    try {
      entries = new Map(await this.deps.listChildren(folder))
    } catch {
      entries = new Map()
    }
    const prefix = folder ? `${folder}/` : ""
    for (const record of this.records.values()) {
      if (
        record.kind !== "upload" ||
        TERMINAL.has(record.status) ||
        record.status === "failed"
      )
        continue
      if (!record.key.startsWith(prefix)) continue
      const rest = record.key.slice(prefix.length)
      const name = topName(rest)
      if (!entries.has(name))
        entries.set(name, isNested(rest) ? "folder" : "file")
    }
    return entries
  }

  private pump(): void {
    // A task resumed while its previous run is still unwinding must wait for that run to finish.
    const unwinding: string[] = []
    while (
      this.active.size < this.options.maxActiveUploads &&
      this.queue.length > 0
    ) {
      const id = this.queue.shift()!
      const record = this.records.get(id)
      if (!record || record.kind !== "upload" || record.status !== "queued")
        continue
      if (this.active.has(id)) {
        unwinding.push(id)
        continue
      }
      this.active.add(id)
      void this.runUpload(record)
    }
    if (unwinding.length > 0) this.queue.unshift(...unwinding)
    this.updateTicker()
  }

  private async runUpload(record: UploadRecord): Promise<void> {
    const controller = new AbortController()
    record.controller = controller
    record.meter.reset()
    try {
      if (record.mode === "single")
        await this.uploadSingle(record, controller.signal)
      else await this.uploadMultipart(record, controller.signal)
      if (!controller.signal.aborted) await this.finishUpload(record)
    } catch (error) {
      if (!isAbortError(error) && !controller.signal.aborted)
        this.fail(record, error)
    } finally {
      if (record.controller === controller) record.controller = null
      record.inflight.clear()
      record.speed = 0
      this.active.delete(record.id)
      this.markDirty(record)
      this.pump()
    }
  }

  private baseHeaders(): Record<string, string> {
    return { ...this.deps.headers(), Accept: "application/json" }
  }

  private mtimeHeader(file: File): Record<string, string> {
    return { [MTIME_HEADER]: String(file.lastModified || this.deps.now()) }
  }

  private async uploadSingle(
    record: UploadRecord,
    signal: AbortSignal
  ): Promise<void> {
    const dir = parentKey(record.key)
    const name = basename(record.key)
    const response = await this.call(
      record,
      record.file.size,
      () => ({
        method: "POST",
        url: this.deps.url("/api/upload", {
          path: dir ? `${dir}/` : "",
          overwrite: record.overwrite || undefined,
        }),
        headers: {
          ...this.baseHeaders(),
          ...this.mtimeHeader(record.file),
          "Content-Type": record.file.type || "application/octet-stream",
          "X-File-Name": encodeURIComponent(name),
        },
        body: record.file,
        onProgress: (loaded) => this.progress(record, 0, loaded),
      }),
      signal
    )
    const body = parseJson<UploadResponse & { etag?: string }>(response.text)
    record.inflight.delete(0)
    record.doneBytes = record.file.size
    if (body?.key) record.key = body.key
    record.etag = body?.etag ?? null
  }

  /** The configured part size, grown (in whole MiB) only when it would need more than 10,000 parts. */
  private partSizeFor(size: number): number {
    if (Math.ceil(size / this.options.partSize) <= MULTIPART_MAX_PARTS)
      return this.options.partSize
    return Math.ceil(size / MULTIPART_MAX_PARTS / MiB) * MiB
  }

  private async uploadMultipart(
    record: UploadRecord,
    signal: AbortSignal
  ): Promise<void> {
    const { file } = record
    if (!record.multipart) {
      const saved = await this.deps.resumeStore
        .get(record.fingerprint)
        .catch(() => null)
      if (saved && saved.size === file.size && saved.key === record.key) {
        record.multipart = {
          uploadId: saved.uploadId,
          key: saved.key,
          partSize: saved.partSize,
          parts: new Map(saved.parts),
          restored: true,
        }
      }
    }
    if (!record.multipart) {
      const response = await this.call(
        record,
        0,
        () => ({
          method: "POST",
          url: this.deps.url("/api/upload", {
            uploads: true,
            path: record.key,
          }),
          headers: {
            ...this.baseHeaders(),
            ...this.mtimeHeader(file),
            "Content-Type": file.type || "application/octet-stream",
          },
        }),
        signal
      )
      const created = parseJson<MultipartCreateResponse>(response.text)
      if (!created?.uploadId)
        throw new TransferHttpError(
          500,
          "bad_response",
          "Upload could not be started"
        )
      record.multipart = {
        uploadId: created.uploadId,
        key: created.key || record.key,
        partSize: this.partSizeFor(file.size),
        parts: new Map(),
        restored: false,
      }
      await this.saveResume(record)
    }

    const multipart = record.multipart
    const totalParts = Math.max(1, Math.ceil(file.size / multipart.partSize))
    const partBytes = (partNumber: number) =>
      Math.min(
        multipart.partSize,
        file.size - (partNumber - 1) * multipart.partSize
      )
    record.doneBytes = 0
    for (const partNumber of multipart.parts.keys())
      record.doneBytes += partBytes(partNumber)

    const pending: number[] = []
    for (let partNumber = 1; partNumber <= totalParts; partNumber++) {
      if (!multipart.parts.has(partNumber)) pending.push(partNumber)
    }

    const parts = new AbortController()
    const stopParts = () => parts.abort()
    signal.addEventListener("abort", stopParts, { once: true })
    const worker = async () => {
      while (pending.length > 0) {
        const partNumber = pending.shift()!
        const start = (partNumber - 1) * multipart.partSize
        const blob = file.slice(start, start + partBytes(partNumber))
        const response = await this.call(
          record,
          blob.size,
          () => ({
            method: "PUT",
            url: this.deps.url("/api/upload", {
              path: multipart.key,
              uploadId: multipart.uploadId,
              partNumber,
            }),
            headers: {
              ...this.baseHeaders(),
              "Content-Type": "application/octet-stream",
            },
            body: blob,
            onProgress: (loaded) => this.progress(record, partNumber, loaded),
          }),
          parts.signal
        )
        const part = parseJson<MultipartPartResponse>(response.text)
        if (!part?.etag)
          throw new TransferHttpError(
            500,
            "bad_response",
            "Part was not acknowledged"
          )
        multipart.parts.set(partNumber, part.etag)
        record.inflight.delete(partNumber)
        record.doneBytes += blob.size
        this.markDirty(record)
        void this.saveResume(record)
      }
    }

    try {
      const workers = Math.min(this.options.partConcurrency, pending.length)
      await Promise.all(Array.from({ length: workers }, worker))
    } catch (error) {
      parts.abort()
      if (isUploadGone(error) && multipart.restored && !signal.aborted) {
        // The server no longer knows this upload (expired/aborted): start over once.
        record.multipart = null
        record.inflight.clear()
        await this.deps.resumeStore
          .delete(record.fingerprint)
          .catch(() => undefined)
        return this.uploadMultipart(record, signal)
      }
      throw error
    } finally {
      signal.removeEventListener("abort", stopParts)
    }

    const response = await this.call(
      record,
      0,
      () => ({
        method: "POST",
        url: this.deps.url("/api/upload", {
          path: multipart.key,
          uploadId: multipart.uploadId,
        }),
        headers: { ...this.baseHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({
          parts: [...multipart.parts.entries()]
            .sort(([a], [b]) => a - b)
            .map(([partNumber, etag]) => ({ partNumber, etag })),
        }),
      }),
      signal
    )
    const completed = parseJson<MultipartCompleteResponse>(response.text)
    record.key = completed?.key || multipart.key
    record.etag = completed?.etag ?? null
    record.doneBytes = file.size
    await this.deps.resumeStore
      .delete(record.fingerprint)
      .catch(() => undefined)
  }

  private async saveResume(record: UploadRecord): Promise<void> {
    const multipart = record.multipart
    if (!multipart) return
    await this.deps.resumeStore
      .put({
        fingerprint: record.fingerprint,
        key: multipart.key,
        uploadId: multipart.uploadId,
        partSize: multipart.partSize,
        size: record.file.size,
        parts: [...multipart.parts.entries()],
        updatedAt: this.deps.now(),
      })
      .catch(() => undefined)
  }

  private async finishUpload(record: UploadRecord): Promise<void> {
    if (!record.etag)
      record.etag = await this.deps.statEtag(record.key).catch(() => null)
    record.multipart = null
    this.emit({
      type: "uploaded",
      id: record.id,
      batchId: record.batchId,
      key: record.key,
      size: record.file.size,
      etag: record.etag,
      file: record.file,
    })
    this.setStatus(record, "completed")
  }

  /**
   * One HTTP request with a pool slot and the retry policy. Resolves with a 2xx response,
   * rejects with an AbortError (pause/cancel/expired session) or the final TransferHttpError.
   */
  private async call(
    record: TaskRecord,
    bytes: number,
    build: () => Omit<TransportRequest, "signal">,
    signal: AbortSignal
  ): Promise<TransportResponse> {
    let retry = 0
    for (;;) {
      const release = await this.pool.acquire(bytes, signal)
      let failure: TransferHttpError
      try {
        if (record.status === "queued") this.setStatus(record, "running")
        const response = await this.deps.transport({ ...build(), signal })
        if (response.status >= 200 && response.status < 300) return response
        failure = errorFromResponse(response, this.deps.now())
      } catch (error) {
        if (isAbortError(error) || signal.aborted) throw abortError()
        failure =
          error instanceof TransferHttpError
            ? error
            : new TransferHttpError(
                0,
                "network",
                error instanceof Error ? error.message : "Network error"
              )
      } finally {
        release()
      }

      if (failure.status === 401) {
        this.sessionExpired()
        throw abortError()
      }
      if (!isRetryableStatus(failure.status)) throw failure
      if (failure.status === 0 && (!this.online || !this.deps.isOnline())) {
        // Offline: wait for the network without spending a retry.
        record.inflight.clear()
        await this.waitOnline(signal)
        continue
      }
      retry++
      if (retry >= MAX_ATTEMPTS) throw failure
      record.retries++
      record.inflight.clear()
      this.markDirty(record)
      await this.deps.sleep(
        failure.retryAfterMs ?? backoffDelay(retry, this.deps.random),
        signal
      )
    }
  }

  private waitOnline(signal: AbortSignal): Promise<void> {
    if (this.online && this.deps.isOnline()) return Promise.resolve()
    return new Promise<void>((resolve, reject) => {
      const wake = () => {
        cleanup()
        resolve()
      }
      const onAbort = () => {
        cleanup()
        reject(abortError())
      }
      const cleanup = () => {
        this.onlineWaiters.delete(wake)
        signal.removeEventListener("abort", onAbort)
      }
      this.onlineWaiters.add(wake)
      signal.addEventListener("abort", onAbort, { once: true })
    })
  }

  private sessionExpired(): void {
    this.pauseAll()
    this.emit({ type: "session-expired" })
  }

  private progress(record: TaskRecord, slot: number, loaded: number): void {
    record.inflight.set(slot, loaded)
    this.markDirty(record)
  }

  private fail(record: TaskRecord, error: unknown): void {
    record.error = toErrorInfo(error)
    this.setStatus(record, "failed")
    this.emit({
      type: "failed",
      id: record.id,
      name: record.kind === "upload" ? basename(record.key) : record.name,
      error: record.error,
    })
  }

  /* ---------------------------------------------------------------------------------------- */
  /* Downloads (the downloader does the I/O; the engine lists and tracks them)                */

  trackDownload(init: DownloadInit): DownloadHandle {
    const id = this.nextId()
    const controller = new AbortController()
    const record: DownloadRecord = {
      kind: "download",
      id,
      batchId: id,
      name: init.name,
      key: init.key,
      folder: init.folder,
      mode: init.mode,
      bytesTotal: init.bytesTotal ?? 0,
      contentType: init.contentType ?? "",
      status: "running",
      retries: 0,
      doneBytes: 0,
      inflight: new Map(),
      controller,
      meter: new SpeedMeter(),
      speed: 0,
      createdAt: this.deps.now(),
    }
    this.records.set(id, record)
    this.orderDirty = true
    if (init.mode === "stream") this.streaming.add(id)
    this.markDirty(record)
    this.updateTicker()

    const finish = () => {
      this.streaming.delete(id)
      record.controller = null
      record.speed = 0
      this.updateTicker()
    }
    return {
      id,
      signal: controller.signal,
      progress: (done, total) => {
        if (record.status !== "running") return
        record.doneBytes = done
        if (total) record.bytesTotal = total
        this.markDirty(record)
      },
      complete: () => {
        if (record.status !== "running") return
        if (record.bytesTotal) record.doneBytes = record.bytesTotal
        finish()
        this.setStatus(record, "completed")
      },
      fail: (error) => {
        if (record.status !== "running") return
        finish()
        this.fail(record, error)
      },
    }
  }

  /* ---------------------------------------------------------------------------------------- */
  /* Controls                                                                                  */

  pause(id: string): void {
    const record = this.records.get(id)
    if (!record || record.kind !== "upload") return
    if (record.status !== "queued" && record.status !== "running") return
    this.setStatus(record, "paused")
    record.controller?.abort()
    record.inflight.clear()
    record.speed = 0
    this.pump()
  }

  resume(id: string, { front = true }: { front?: boolean } = {}): void {
    const record = this.records.get(id)
    if (!record || record.kind !== "upload" || record.status !== "paused")
      return
    record.error = undefined
    this.setStatus(record, "queued")
    if (front) this.queue.unshift(id)
    else this.queue.push(id)
    this.pump()
  }

  retry(id: string): void {
    const record = this.records.get(id)
    if (!record || record.kind !== "upload" || record.status !== "failed")
      return
    record.error = undefined
    record.retries = 0
    this.setStatus(record, "queued")
    this.queue.unshift(id)
    this.pump()
  }

  cancel(id: string): void {
    const record = this.records.get(id)
    if (!record || TERMINAL.has(record.status)) return
    this.setStatus(record, "canceled")
    record.controller?.abort()
    record.inflight.clear()
    record.speed = 0
    if (record.kind === "download") {
      this.streaming.delete(id)
      this.updateTicker()
      return
    }
    const multipart = record.multipart
    record.multipart = null
    if (multipart) {
      void this.deps.resumeStore
        .delete(record.fingerprint)
        .catch(() => undefined)
      void this.deps
        .transport({
          method: "DELETE",
          url: this.deps.url("/api/upload", {
            path: multipart.key,
            uploadId: multipart.uploadId,
          }),
          headers: this.baseHeaders(),
          signal: new AbortController().signal,
        })
        .catch(() => undefined)
    }
    this.pump()
  }

  /** Drop a finished, failed or canceled task from the list. */
  remove(id: string): void {
    const record = this.records.get(id)
    if (!record) return
    if (
      record.status === "queued" ||
      record.status === "running" ||
      record.status === "paused"
    ) {
      this.cancel(id)
    } else if (record.status === "failed") {
      this.setStatus(record, "canceled")
    }
    this.records.delete(id)
    this.streaming.delete(id)
    this.dirty.add(id)
    this.orderDirty = true
    this.scheduleFlush()
  }

  pauseAll(): void {
    for (const record of this.records.values()) {
      if (
        record.kind === "upload" &&
        (record.status === "queued" || record.status === "running")
      )
        this.pause(record.id)
    }
  }

  resumeAll(): void {
    for (const record of this.records.values()) {
      if (record.kind === "upload" && record.status === "paused")
        this.resume(record.id, { front: false })
    }
  }

  retryFailed(): void {
    for (const record of this.records.values()) {
      if (record.kind === "upload" && record.status === "failed") {
        record.error = undefined
        record.retries = 0
        this.setStatus(record, "queued")
        this.queue.push(record.id)
      }
    }
    this.pump()
  }

  cancelAll(): void {
    for (const record of [...this.records.values()]) {
      if (
        record.status === "queued" ||
        record.status === "running" ||
        record.status === "paused"
      )
        this.cancel(record.id)
    }
  }

  /** Remove completed and canceled tasks. */
  clearFinished(): void {
    for (const record of [...this.records.values()]) {
      if (TERMINAL.has(record.status)) this.remove(record.id)
    }
  }

  /* ---------------------------------------------------------------------------------------- */
  /* Bookkeeping and publishing                                                                */

  private nextId(): string {
    this.sequence += 1
    return `t${this.deps.now().toString(36)}${this.sequence.toString(36)}`
  }

  private setStatus(record: TaskRecord, status: TransferStatus): void {
    if (record.status === status) return
    const batch =
      record.kind === "upload" ? this.batches.get(record.batchId) : undefined
    if (batch) {
      this.count(batch, record.status, -1)
      this.count(batch, status, 1)
    }
    record.status = status
    if (
      status === "completed" ||
      status === "failed" ||
      status === "canceled"
    ) {
      record.finishedAt = this.deps.now()
    } else {
      record.finishedAt = undefined
    }
    this.markDirty(record)
    if (batch) this.checkSettled(batch)
  }

  private count(
    batch: UploadBatch,
    status: TransferStatus,
    delta: number
  ): void {
    if (status === "completed") batch.completed += delta
    else if (status === "failed") batch.failed += delta
    else if (status === "canceled") batch.canceled += delta
  }

  private checkSettled(batch: UploadBatch): void {
    const finished =
      batch.completed + batch.failed + batch.canceled >= batch.total
    if (finished && !batch.settled) {
      batch.settled = true
      this.emit({ type: "batch-settled", batch: { ...batch } })
    } else if (!finished) {
      batch.settled = false
    }
  }

  private bytesDone(record: TaskRecord): number {
    let total = record.doneBytes
    for (const loaded of record.inflight.values()) total += loaded
    const size = record.kind === "upload" ? record.file.size : record.bytesTotal
    return size > 0 ? Math.min(total, size) : total
  }

  private view(record: TaskRecord): TransferView {
    const bytesTotal =
      record.kind === "upload" ? record.file.size : record.bytesTotal
    const bytesDone =
      record.status === "completed" && bytesTotal > 0
        ? bytesTotal
        : this.bytesDone(record)
    const speed = record.status === "running" ? Math.round(record.speed) : 0
    return {
      id: record.id,
      kind: record.kind,
      mode: record.mode,
      name: record.kind === "upload" ? basename(record.key) : record.name,
      key: record.key,
      folder: record.kind === "upload" ? parentKey(record.key) : record.folder,
      status: record.status,
      bytesTotal,
      bytesDone,
      speed,
      eta:
        record.status === "running" && bytesTotal > 0
          ? estimateSeconds(bytesTotal - bytesDone, speed)
          : null,
      error: record.error,
      contentType:
        record.kind === "upload" ? record.file.type : record.contentType,
      hasLocalFile: record.kind === "upload",
      retries: record.retries,
      batchId: record.batchId,
      createdAt: record.createdAt,
      finishedAt: record.finishedAt,
    }
  }

  private markDirty(record: TaskRecord): void {
    this.dirty.add(record.id)
    this.scheduleFlush()
  }

  private scheduleFlush(): void {
    if (this.flushTimer !== null) return
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null
      this.flush()
    }, this.options.flushIntervalMs)
  }

  /** Keeps speeds/ETAs fresh (and lets stalled speeds decay) while something is moving. */
  private updateTicker(): void {
    const busy = this.active.size > 0 || this.streaming.size > 0
    if (busy && this.ticker === null) {
      this.ticker = setInterval(
        () => {
          for (const id of this.active) this.dirty.add(id)
          for (const id of this.streaming) this.dirty.add(id)
          this.scheduleFlush()
        },
        Math.max(250, this.options.flushIntervalMs * 4)
      )
    } else if (!busy && this.ticker !== null) {
      clearInterval(this.ticker)
      this.ticker = null
    }
  }

  /** Publish dirty records to the store (structural sharing: unchanged tasks keep their object). */
  flush(): void {
    if (this.flushTimer !== null) {
      clearTimeout(this.flushTimer)
      this.flushTimer = null
    }
    const now = this.deps.now()
    const state = this.store.getState()
    let tasks = state.tasks
    let changed = false
    const write = (id: string, view: TransferView | undefined) => {
      if (!changed) {
        tasks = { ...tasks }
        changed = true
      }
      const mutable = tasks as Record<string, TransferView>
      if (view) mutable[id] = view
      else delete mutable[id]
    }

    for (const id of this.dirty) {
      const record = this.records.get(id)
      if (!record) {
        if (id in tasks) write(id, undefined)
        continue
      }
      if (record.status === "running")
        record.speed = record.meter.sample(this.bytesDone(record), now)
      const view = this.view(record)
      const previous = tasks[id]
      if (!previous || !sameView(previous, view)) write(id, view)
    }
    this.dirty.clear()

    const order = this.orderDirty ? [...this.records.keys()] : state.order
    this.orderDirty = false
    if (!changed && order === state.order) return
    const summary = computeSummary(order, tasks)
    this.store.setState({
      tasks,
      order,
      summary: sameSummary(summary, state.summary) ? state.summary : summary,
    })
  }

  /** Stops timers (tests, hot reload). */
  dispose(): void {
    if (this.flushTimer !== null) clearTimeout(this.flushTimer)
    if (this.ticker !== null) clearInterval(this.ticker)
    this.flushTimer = null
    this.ticker = null
  }
}

/** `setTimeout` that rejects with an AbortError when `signal` aborts. */
export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError())
      return
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(abortError())
    }
    signal.addEventListener("abort", onAbort, { once: true })
  })
}
