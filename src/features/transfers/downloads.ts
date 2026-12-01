/**
 * Downloads. In the web app the session cookie authenticates plain navigations, so the browser's
 * own downloader streams straight to disk (no blobs in memory, resumable, native UI). The panel
 * lists them as "handed to your browser". Extension embed mode has no cookie session: there we
 * fetch with the Authorization header and stream into a Blob, with real progress.
 */
import { basename, parentKey } from "@shared/paths"

import { apiFetch, apiUrl, getApiConfig, type ApiRequestInit } from "@/lib/api"
import { downloadUrl } from "@/lib/paths"

import { transferEngine } from "./transfers"

export interface DownloadTarget {
  key: string
  name?: string
  isDir?: boolean
  size?: number
  contentType?: string
}

export interface ArchiveDownload {
  /** Files and/or folders. */
  keys: readonly string[]
  /** Folder the selection lives in: entries become relative to it and the zip is `<base>.zip`. */
  base?: string
}

/* -------------------------------------------------------------------------------------------- */
/* Download lane: browser hand-offs are paced (two per second) so a burst of single downloads   */
/* neither floods the connection nor trips the browser's "multiple downloads" block at once.     */

const LANE_SLOTS = 2
const LANE_HOLD_MS = 1000
const ARCHIVE_ERROR_WINDOW_MS = 6000
let laneBusy = 0
const laneQueue: Array<() => void> = []

function runInLane(task: () => void): void {
  laneQueue.push(task)
  drainLane()
}

function drainLane(): void {
  while (laneBusy < LANE_SLOTS && laneQueue.length > 0) {
    const task = laneQueue.shift()!
    laneBusy++
    try {
      task()
    } finally {
      setTimeout(() => {
        laneBusy--
        drainLane()
      }, LANE_HOLD_MS)
    }
  }
}

function clickLink(href: string, filename?: string): void {
  const link = document.createElement("a")
  link.href = href
  if (filename) link.download = filename
  link.rel = "noopener"
  link.style.display = "none"
  document.body.append(link)
  link.click()
  link.remove()
}

/**
 * POST a form into a hidden iframe: an attachment response becomes a download and the page stays
 * put; an error response loads into the iframe instead, where we can read it.
 */
function postForm(
  action: string,
  fields: Record<string, string>,
  onError: (message: string) => void
): void {
  const name = `davflare-download-${Math.random().toString(36).slice(2)}`
  const frame = document.createElement("iframe")
  frame.name = name
  frame.hidden = true
  frame.tabIndex = -1
  frame.setAttribute("aria-hidden", "true")
  frame.addEventListener("load", () => {
    let message = ""
    try {
      message = frame.contentDocument?.body?.textContent?.trim() ?? ""
    } catch {
      // cross-origin error page: nothing to read
    }
    if (message) onError(message.slice(0, 300))
  })
  document.body.append(frame)

  const form = document.createElement("form")
  form.method = "POST"
  form.action = action
  form.target = name
  form.enctype = "application/x-www-form-urlencoded"
  form.hidden = true
  for (const [field, value] of Object.entries(fields)) {
    const input = document.createElement("input")
    input.type = "hidden"
    input.name = field
    input.value = value
    form.append(input)
  }
  document.body.append(form)
  form.submit()
  form.remove()
  setTimeout(() => frame.remove(), 10 * 60_000)
}

function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  clickLink(url, filename)
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Embed mode: authenticated fetch streamed into a Blob with progress, then saved. */
async function streamDownload(options: {
  name: string
  key: string
  folder: string
  path: string
  init: ApiRequestInit
  size?: number
  contentType?: string
}): Promise<void> {
  const handle = transferEngine.trackDownload({
    name: options.name,
    key: options.key,
    folder: options.folder,
    mode: "stream",
    bytesTotal: options.size,
    contentType: options.contentType,
  })
  try {
    const response = await apiFetch(options.path, {
      ...options.init,
      signal: handle.signal,
    })
    const total =
      Number(response.headers.get("Content-Length")) || options.size || 0
    const type =
      response.headers.get("Content-Type") ??
      options.contentType ??
      "application/octet-stream"
    const chunks: Uint8Array<ArrayBuffer>[] = []
    let received = 0
    const reader = response.body?.getReader()
    if (reader) {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        chunks.push(value as Uint8Array<ArrayBuffer>)
        received += value.byteLength
        handle.progress(received, total)
      }
    } else {
      chunks.push(new Uint8Array(await response.arrayBuffer()))
    }
    saveBlob(new Blob(chunks, { type }), options.name)
    handle.complete()
  } catch (error) {
    if (!handle.signal.aborted) handle.fail(error)
  }
}

const embedded = () => getApiConfig().mode === "embed"

/** One file through the browser's downloader (`/api/download`, attachment + Range). */
export function downloadFile(item: DownloadTarget): void {
  const name = item.name ?? basename(item.key)
  const folder = parentKey(item.key)
  if (embedded()) {
    void streamDownload({
      name,
      key: item.key,
      folder,
      path: "/api/download",
      init: { query: { path: item.key }, headers: { Accept: "*/*" } },
      size: item.size,
      contentType: item.contentType,
    })
    return
  }
  const handle = transferEngine.trackDownload({
    name,
    key: item.key,
    folder,
    mode: "browser",
    bytesTotal: item.size,
    contentType: item.contentType,
  })
  runInLane(() => {
    clickLink(downloadUrl(item.key), name)
    handle.complete()
  })
}

/** A whole folder as `<folder>.zip` (entries relative to the folder). */
export function downloadFolder(item: DownloadTarget): void {
  const key = item.key.replace(/\/+$/, "")
  const name = `${item.name ?? basename(key)}.zip`
  if (embedded()) {
    void streamDownload({
      name,
      key,
      folder: parentKey(key),
      path: "/api/archive",
      init: { query: { path: key }, headers: { Accept: "application/zip" } },
      contentType: "application/zip",
    })
    return
  }
  const handle = transferEngine.trackDownload({
    name,
    key,
    folder: parentKey(key),
    mode: "browser",
    contentType: "application/zip",
  })
  runInLane(() => {
    clickLink(apiUrl("/api/archive", { path: key }), name)
    handle.complete()
  })
}

/** A multi-selection as one zip (`POST /api/archive`, legacy semantics for `keys` + `base`). */
export function downloadArchive(request: ArchiveDownload): void {
  const keys = request.keys
    .map((key) => key.replace(/\/+$/, ""))
    .filter(Boolean)
  if (keys.length === 0) return
  const base = (request.base ?? "").replace(/^\/+|\/+$/g, "")
  const name = `${base ? basename(base) : "archive"}.zip`
  if (embedded()) {
    void streamDownload({
      name,
      key: "",
      folder: base,
      path: "/api/archive",
      init: {
        method: "POST",
        json: base ? { keys, base } : { keys },
        headers: { Accept: "application/zip" },
      },
      contentType: "application/zip",
    })
    return
  }
  const handle = transferEngine.trackDownload({
    name,
    key: "",
    folder: base,
    mode: "browser",
    contentType: "application/zip",
  })
  const fields: Record<string, string> = { keys: JSON.stringify(keys) }
  if (base) fields.base = base
  runInLane(() => {
    postForm(apiUrl("/api/archive"), fields, (message) =>
      handle.fail(new Error(message))
    )
    // An error page shows up within moments; after that the zip belongs to the browser.
    setTimeout(() => handle.complete(), ARCHIVE_ERROR_WINDOW_MS)
  })
}

/** What "Download" does for a selection: a file directly, a folder or several items as a zip. */
export function downloadItems(
  items: readonly DownloadTarget[],
  folder: string
): void {
  if (items.length === 0) return
  if (items.length === 1) {
    const [item] = items
    if (item.isDir) downloadFolder(item)
    else downloadFile(item)
    return
  }
  downloadArchive({ keys: items.map((item) => item.key), base: folder })
}
