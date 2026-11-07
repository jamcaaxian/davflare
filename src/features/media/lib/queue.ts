import { isApiError } from "@/lib/api"

import { mediaApi } from "./api"
import { generateThumbnails, storeThumbnails, UnsupportedMediaError, type ThumbSource } from "./pipeline"
import { getThumb, learnAspect, rememberLocalUrl, setThumb } from "./thumb-store"

/**
 * The thumbnail work queue: two jobs at a time, one job per ETag, visible tiles first.
 *
 * Remote jobs exist while something on screen wants them (`requestThumbnail` returns a release
 * function): a tile that scrolls away before its turn is dropped, and one whose download is still
 * running is aborted. Local jobs (just-uploaded files, bytes already in memory) always run.
 */
const MAX_RUNNING = 2
const RETRY_AFTER_MS = 60_000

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
    if (!best || job.priority > best.priority || (job.priority === best.priority && job.seq < best.seq)) best = job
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
    if (job.probe && (await mediaApi.thumbExists(etag, "grid", signal))) {
      setThumb(etag, { status: "ready" })
      return
    }
    const generated = await generateThumbnails(job.source, signal)
    await storeThumbnails(job.source, generated, signal)
    learnAspect(etag, generated.grid.width, generated.grid.height)
    setThumb(etag, { status: "ready", localUrl: rememberLocalUrl(etag, generated.grid.blob) })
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
  if (entry.status === "failed" && Date.now() - (entry.failedAt ?? 0) < RETRY_AFTER_MS) return false
  return true
}

/** Ask for a thumbnail while a tile is on screen; call the returned function when it leaves. */
export function requestThumbnail(source: ThumbSource, options: { probe: boolean }): () => void {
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
export function enqueueLocalThumbnail(source: ThumbSource & { file: Blob }): void {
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

/** Test helper. */
export function queueSnapshot() {
  return { running, queued: [...jobs.values()].filter((job) => !job.running).map((job) => job.source.etag) }
}
