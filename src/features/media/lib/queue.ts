import { mediaKindOf } from "@shared/api/photos"

import { isApiError } from "@/lib/api"

import { mediaApi } from "./api"
import { recordServerThumbnail } from "./exif-refresh"
import {
  generateThumbnails,
  storeThumbnails,
  UnsupportedMediaError,
  type ThumbSource,
} from "./pipeline"
import {
  getThumb,
  learnAspect,
  rememberLocalUrl,
  setThumb,
} from "./thumb-store"

/**
 * The thumbnail work queue: one job per ETag, visible tiles first.
 *
 * A missing thumbnail is built on the server first (Cloudflare Images: the original never travels
 * to the browser); when the server cannot (video, RAW, too large, quota spent) the browser builds
 * it from the original. Server jobs only wait on the network, so four run at once; browser
 * generation decodes full-size photos, so at most two of those run.
 *
 * Remote jobs exist while something on screen wants them (`requestThumbnail` returns a release
 * function): a tile that scrolls away before its turn is dropped, and one whose download is still
 * running is aborted. Local jobs (just-uploaded files, bytes already in memory) always run, in the
 * browser.
 */
const MAX_RUNNING = 4
const MAX_BROWSER_GENERATING = 2
const RETRY_AFTER_MS = 60_000

/** Cleared for the session when the server says it cannot (no binding, monthly quota spent). */
let serverThumbnails = true
let browserGenerating = 0
const browserWaiters: Array<() => void> = []

async function withBrowserSlot<T>(
  task: () => Promise<T>,
  signal: AbortSignal
): Promise<T> {
  while (browserGenerating >= MAX_BROWSER_GENERATING) {
    await new Promise<void>((resolve) => browserWaiters.push(resolve))
    signal.throwIfAborted()
  }
  browserGenerating++
  try {
    return await task()
  } finally {
    browserGenerating--
    browserWaiters.shift()?.()
  }
}

/**
 * - `ready`: the server built both sizes, or already had them (it checks first, so this replaces
 *   the HEAD probe — one round trip instead of two on a slow link).
 * - `absent`: the server answered that it will not build them, after checking they do not exist.
 * - `unknown`: not asked (videos, server off for the session) or no answer (network error).
 */
async function generateOnServer(
  source: ThumbSource,
  signal: AbortSignal
): Promise<"ready" | "absent" | "unknown"> {
  if (
    !serverThumbnails ||
    mediaKindOf(source.key, source.contentType) !== "image"
  )
    return "unknown"
  try {
    const result = await mediaApi.generateThumbs(
      source.key,
      source.etag,
      signal
    )
    learnAspect(source.etag, result.grid.width, result.grid.height)
    // Only items without photo-index facts get here, so record them even when the thumbnails
    // already existed: they are keyed by content, and a copy in another folder (or one thumbnailed
    // elsewhere) has no entry in this folder's index yet — without one it has no capture date.
    recordServerThumbnail({
      key: source.key,
      etag: source.etag,
      display: result.display,
    })
    return "ready"
  } catch (error) {
    if (signal.aborted || (error as Error)?.name === "AbortError") throw error
    if (!isApiError(error)) return "unknown"
    if (error.code === "stale_source") throw error
    // Not configured / quota spent (checked after "already there"), or a principal that may not
    // write thumbnails: stop asking for the rest of the session.
    if (error.status === 503 || error.status === 403) serverThumbnails = false
    if (error.status === 503) return "absent"
    if (error.status === 401 || error.status === 403) return "unknown"
    return error.status >= 400 && error.status < 500 ? "absent" : "unknown"
  }
}

const Priority = { Local: 0, Visible: 1 } as const
type Priority = (typeof Priority)[keyof typeof Priority]

interface Job {
  source: ThumbSource
  priority: Priority
  /** Viewers interested in a remote job; local jobs ignore it. */
  wanted: number
  local: boolean
  /** Check `HEAD /api/thumbs` first (the item had no `media`, so the thumbnail may exist). */
  probe: boolean
  controller: AbortController
  running: boolean
  seq: number
}

const jobs = new Map<string, Job>()
let running = 0
let seq = 0

function nextJob(): Job | undefined {
  let best: Job | undefined
  for (const job of jobs.values()) {
    if (job.running) continue
    if (
      !best ||
      job.priority > best.priority ||
      (job.priority === best.priority && job.seq < best.seq)
    )
      best = job
  }
  return best
}

function pump() {
  while (running < MAX_RUNNING) {
    const job = nextJob()
    if (!job) return
    void run(job)
  }
}

async function run(job: Job) {
  const { etag } = job.source
  job.running = true
  running++
  const { signal } = job.controller
  try {
    const server = job.local
      ? "unknown"
      : await generateOnServer(job.source, signal)
    if (
      server === "ready" ||
      (server === "unknown" &&
        job.probe &&
        (await mediaApi.thumbExists(etag, "grid", signal)))
    ) {
      setThumb(etag, { status: "ready" })
      return
    }
    const generated = await withBrowserSlot(
      () => generateThumbnails(job.source, signal),
      signal
    )
    await storeThumbnails(job.source, generated, signal)
    learnAspect(etag, generated.grid.width, generated.grid.height)
    setThumb(etag, {
      status: "ready",
      localUrl: rememberLocalUrl(etag, generated.grid.blob),
    })
  } catch (error) {
    if (signal.aborted || (error as Error)?.name === "AbortError") {
      setThumb(etag, { status: "unknown" })
    } else if (error instanceof UnsupportedMediaError) {
      setThumb(etag, { status: "unsupported" })
    } else if (isApiError(error) && error.code === "stale_source") {
      // The file changed while we worked; its new ETag gets its own job.
      setThumb(etag, { status: "unsupported" })
    } else {
      setThumb(etag, { status: "failed", failedAt: Date.now() })
    }
  } finally {
    running--
    jobs.delete(etag)
    pump()
  }
}

function canStart(etag: string): boolean {
  const entry = getThumb(etag)
  if (entry.status === "ready" || entry.status === "unsupported") return false
  if (
    entry.status === "failed" &&
    Date.now() - (entry.failedAt ?? 0) < RETRY_AFTER_MS
  )
    return false
  return true
}

/** Ask for a thumbnail while a tile is on screen; call the returned function when it leaves. */
export function requestThumbnail(
  source: ThumbSource,
  options: { probe: boolean }
): () => void {
  let job = jobs.get(source.etag)
  if (!job) {
    if (!canStart(source.etag)) return () => undefined
    job = {
      source,
      priority: Priority.Visible,
      wanted: 0,
      local: false,
      probe: options.probe,
      controller: new AbortController(),
      running: false,
      seq: seq++,
    }
    jobs.set(source.etag, job)
    setThumb(source.etag, { status: "pending" })
  }
  const current = job
  current.wanted++
  if (current.priority < Priority.Visible) current.priority = Priority.Visible
  pump()

  let released = false
  return () => {
    if (released) return
    released = true
    current.wanted--
    if (current.wanted > 0 || current.local) return
    if (current.running) {
      current.controller.abort()
    } else {
      jobs.delete(source.etag)
      setThumb(source.etag, { status: "unknown" })
    }
  }
}

/** Thumbnails for a file the user just uploaded, from the bytes still in memory. */
export function enqueueLocalThumbnail(
  source: ThumbSource & { file: Blob }
): void {
  const existing = jobs.get(source.etag)
  if (existing) {
    // Prefer the local bytes over downloading them again.
    if (!existing.running) existing.source = source
    existing.local = true
    return
  }
  if (getThumb(source.etag).status === "ready") return
  jobs.set(source.etag, {
    source,
    priority: Priority.Local,
    wanted: 0,
    local: true,
    probe: false,
    controller: new AbortController(),
    running: false,
    seq: seq++,
  })
  setThumb(source.etag, { status: "pending" })
  pump()
}

/** Test helper: forget that the server said no. */
export function resetServerThumbnails(): void {
  serverThumbnails = true
}

/** Test helper. */
export function queueSnapshot() {
  return {
    running,
    queued: [...jobs.values()]
      .filter((job) => !job.running)
      .map((job) => job.source.etag),
  }
}
