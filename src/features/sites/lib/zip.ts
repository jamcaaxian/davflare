import { unzip } from "fflate"
import type { PrepareStaticResponse } from "@shared/api"

import { apiFetch, isApiError } from "@/lib/api"

import { sitesApi } from "../api"

/** Safety caps for a browser-side unzip (the file is held in memory). */
export const DEPLOY_MAX_FILES = 2000
export const DEPLOY_MAX_BYTES = 200 * 1000 * 1000

export interface ZipEntry {
  /** Path inside the site, no leading slash, no `.`/`..`. */
  path: string
  data: Uint8Array
}

export interface ZipContents {
  entries: ZipEntry[]
  totalSize: number
  /** Entries skipped (unsafe paths, macOS metadata, junk files). */
  skipped: number
  /** A single wrapper folder (`dist/`) was removed from every path. */
  strippedRoot: string | null
}

/** A safe relative path inside the site, or null for anything that could escape it (zip-slip). */
export function safeArchivePath(path: string): string | null {
  if (!path || path.startsWith("/") || /^[A-Za-z]:/.test(path)) return null
  const parts = path.replace(/\\/g, "/").split("/").filter(Boolean)
  if (parts.length === 0 || parts.some((part) => part === ".." || part === "."))
    return null
  // eslint-disable-next-line no-control-regex -- control characters never belong in a file name
  if (parts.some((part) => /[\u0000-\u001f]/.test(part))) return null
  return parts.join("/")
}

function isJunk(path: string): boolean {
  const normalized = path.replace(/\\/g, "/")
  const name = normalized.split("/").pop() ?? ""
  return (
    normalized.endsWith("/") ||
    normalized.startsWith("__MACOSX/") ||
    normalized.includes("/__MACOSX/") ||
    name === ".DS_Store" ||
    name === "Thumbs.db"
  )
}

/**
 * Zips built with "compress folder" wrap everything in one directory. When there is no
 * `index.html` at the top but the whole archive sits in one folder, the site starts inside it.
 */
export function stripSingleRoot(entries: ZipEntry[]): {
  entries: ZipEntry[]
  root: string | null
} {
  if (
    entries.length === 0 ||
    entries.some((entry) => entry.path === "index.html")
  )
    return { entries, root: null }
  const roots = new Set(entries.map((entry) => entry.path.split("/")[0]))
  if (roots.size !== 1) return { entries, root: null }
  const root = [...roots][0]!
  if (entries.some((entry) => !entry.path.startsWith(`${root}/`)))
    return { entries, root: null }
  return {
    entries: entries.map((entry) => ({
      ...entry,
      path: entry.path.slice(root.length + 1),
    })),
    root,
  }
}

export function unzipBuffer(
  buffer: ArrayBuffer
): Promise<Record<string, Uint8Array>> {
  return new Promise((resolve, reject) =>
    unzip(new Uint8Array(buffer), (error, out) =>
      error ? reject(error) : resolve(out)
    )
  )
}

export async function readZip(buffer: ArrayBuffer): Promise<ZipContents> {
  const raw = await unzipBuffer(buffer)
  let skipped = 0
  let entries: ZipEntry[] = []
  for (const [rawPath, data] of Object.entries(raw)) {
    if (isJunk(rawPath)) {
      // Directory entries are bookkeeping, not skipped content.
      if (!rawPath.endsWith("/")) skipped += 1
      continue
    }
    const path = safeArchivePath(rawPath)
    if (path === null) {
      skipped += 1
      continue
    }
    entries.push({ path, data })
  }
  const stripped = stripSingleRoot(entries)
  entries = stripped.entries
  return {
    entries,
    totalSize: entries.reduce((sum, entry) => sum + entry.data.byteLength, 0),
    skipped,
    strippedRoot: stripped.root,
  }
}

export type ZipProblem = "empty" | "too-many" | "too-large"

export function zipProblem(
  contents: Pick<ZipContents, "entries" | "totalSize">
): ZipProblem | null {
  if (contents.entries.length === 0) return "empty"
  if (contents.entries.length > DEPLOY_MAX_FILES) return "too-many"
  if (contents.totalSize > DEPLOY_MAX_BYTES) return "too-large"
  return null
}

export type DeployPhase = "preparing" | "uploading" | "done"

export interface DeployProgress {
  phase: DeployPhase
  files: number
  totalFiles: number
  bytes: number
  totalBytes: number
}

export type Upload = (
  key: { folder: string; name: string },
  data: Uint8Array,
  signal: AbortSignal
) => Promise<void>

function contentTypeOf(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? ""
  const types: Record<string, string> = {
    html: "text/html",
    css: "text/css",
    js: "text/javascript",
    json: "application/json",
    svg: "image/svg+xml",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
    txt: "text/plain",
  }
  return types[ext] ?? "application/octet-stream"
}

/** One file into `sites/<slug>/…`, replacing a same-named file. */
export const uploadFile: Upload = async ({ folder, name }, data, signal) => {
  const copy = new Uint8Array(data.byteLength)
  copy.set(data)
  await apiFetch("/api/upload", {
    method: "POST",
    query: { path: folder, overwrite: true },
    headers: {
      "Content-Type": contentTypeOf(name),
      "X-File-Name": encodeURIComponent(name),
    },
    body: new Blob([copy.buffer]),
    signal,
  })
}

export interface DeployOptions {
  slug: string
  entries: readonly ZipEntry[]
  /** Remove everything the site has first (config such as SPA/password/domain is kept). */
  clear: boolean
  signal: AbortSignal
  onProgress?: (progress: DeployProgress) => void
  concurrency?: number
  /** Injectable for tests. */
  upload?: Upload
  prepare?: (slug: string, signal: AbortSignal) => Promise<unknown>
  clearSite?: (slug: string) => Promise<unknown>
}

/**
 * Zip deploy: `prepareStatic` (drops generated files and manifests so the site becomes a plain
 * one) or a full clear → upload every file (a few at a time, byte-accurate progress).
 */
export async function deployZip(
  options: DeployOptions
): Promise<{ files: number; bytes: number }> {
  const { slug, entries, signal } = options
  const upload = options.upload ?? uploadFile
  const totalBytes = entries.reduce(
    (sum, entry) => sum + entry.data.byteLength,
    0
  )
  const state: DeployProgress = {
    phase: "preparing",
    files: 0,
    totalFiles: entries.length,
    bytes: 0,
    totalBytes,
  }
  const report = () => options.onProgress?.({ ...state })
  report()
  if (options.clear)
    await (options.clearSite ?? ((s: string) => sitesApi.remove(s, false)))(
      slug
    )
  else
    await (
      options.prepare ??
      ((s: string, sig: AbortSignal) =>
        sitesApi.post<PrepareStaticResponse>(
          { slug: s, prepareStatic: true },
          sig
        ))
    )(slug, signal)
  state.phase = "uploading"
  report()

  let next = 0
  const workers = Array.from(
    { length: Math.min(options.concurrency ?? 4, entries.length) },
    async () => {
      while (next < entries.length) {
        if (signal.aborted) throw new DOMException("Aborted", "AbortError")
        const entry = entries[next++]!
        const parts = entry.path.split("/")
        const name = parts.pop()!
        const folder = `sites/${slug}/${parts.length ? `${parts.join("/")}/` : ""}`
        await upload({ folder, name }, entry.data, signal)
        state.files += 1
        state.bytes += entry.data.byteLength
        report()
      }
    }
  )
  await Promise.all(workers)
  state.phase = "done"
  report()
  return { files: state.files, bytes: state.bytes }
}

export function deployErrorMessage(error: unknown): string | null {
  if ((error as { name?: string } | null)?.name === "AbortError") return null
  return isApiError(error)
    ? error.message
    : error instanceof Error
      ? error.message
      : null
}
