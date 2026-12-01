/**
 * Archive service: zip folders, files and multi-selections as a stream.
 * Consumers: /api/archive (files slice), folder shares `/share/{token}?download=1` (sharing slice),
 * MCP `zip` (wave 3).
 *
 * Entry semantics follow legacy/functions/api/_zip.ts: a folder contributes its descendants (its own
 * marker is not an entry); folder markers without children become empty directory entries; an object
 * that has children is never written as a file (it would collide with the directory of the same
 * name); internal `_$flaredrive$/` keys are never included. Entry times are the logical mtime.
 *
 * The whole archive is planned before streaming, so validation errors are proper HTTP errors and the
 * exact byte size is known (`size`, for Content-Length). Each body is fetched with an ETag
 * condition: an object modified mid-download aborts the stream instead of corrupting the archive.
 */
import {
  ancestorKeys,
  basename,
  cleanPath,
  normalizeKey,
  parentKey,
} from "@shared/paths"
import {
  badRequest,
  expectKey,
  HttpError,
  notFound,
  tooManyObjects,
} from "../../core/http"
import {
  isDirectoryMarker,
  logicalMtime,
  Storage,
  type Entry,
} from "../../core/storage"
import type { Env } from "../../env"
import { zipLayout, zipStream, type ZipEntry } from "./zip"

/**
 * Entries per archive. Every file costs one R2 read (plus one list per 1000 objects); the paid plan
 * allows 10,000 subrequests per invocation and streaming runs inside the same invocation.
 */
export const MAX_ARCHIVE_ENTRIES = 8000

export interface ArchiveStream {
  /** Suggested download name, e.g. `Photos.zip` or `archive.zip`. */
  filename: string
  stream: ReadableStream<Uint8Array>
  /** Exact byte length of `stream` (for Content-Length / progress bars). */
  size: number
}

interface BuildOptions {
  /** Entry names become relative to this folder key (no trailing slash). */
  stripPrefix: string | null
  filename: string
}

function relativeName(key: string, stripPrefix: string | null): string {
  return stripPrefix && key.startsWith(`${stripPrefix}/`)
    ? key.slice(stripPrefix.length + 1)
    : key
}

async function openBody(
  bucket: R2Bucket,
  object: R2Object
): Promise<ReadableStream<Uint8Array>> {
  const current = await bucket.get(object.key, {
    onlyIf: { etagMatches: object.etag },
  })
  if (!current || !("body" in current))
    throw new Error(`"${object.key}" changed while zipping`)
  return current.body
}

/**
 * Resolve the selected keys with one listing per parent folder (a UI multi-select usually lives in
 * one folder) instead of one HEAD per key.
 */
async function resolveSelection(
  storage: Storage,
  keys: readonly string[]
): Promise<Map<string, Entry>> {
  const byParent = new Map<string, string[]>()
  for (const key of keys) {
    const parent = parentKey(key)
    byParent.set(parent, [...(byParent.get(parent) ?? []), key])
  }
  const resolved = new Map<string, Entry>()
  for (const [parent, members] of byParent) {
    const wanted = new Set(members)
    for (const entry of await storage.listAllChildren(
      parent ? `${parent}/` : ""
    )) {
      if (wanted.has(entry.key)) resolved.set(entry.key, entry)
    }
  }
  return resolved
}

async function collectDescendants(
  storage: Storage,
  key: string,
  already: number
): Promise<R2Object[]> {
  const remaining = MAX_ARCHIVE_ENTRIES - already
  if (remaining <= 0) throw tooManyObjects(MAX_ARCHIVE_ENTRIES)
  try {
    return await storage.collectTree(key, remaining)
  } catch (error) {
    if (error instanceof HttpError && error.code === "too_many_objects")
      throw tooManyObjects(MAX_ARCHIVE_ENTRIES)
    throw error
  }
}

async function build(
  env: Env,
  keys: readonly string[],
  options: BuildOptions
): Promise<ArchiveStream> {
  const storage = new Storage(env.BUCKET)
  const objects = new Map<string, R2Object>()
  const emptyDirs = new Map<string, Date>()

  const selection = await resolveSelection(storage, keys)
  for (const key of keys) {
    const entry = selection.get(key)
    if (!entry) continue // missing keys are skipped (legacy)
    if (entry.kind === "file") {
      objects.set(key, entry.object)
      continue
    }
    const descendants = await collectDescendants(storage, key, objects.size)
    if (descendants.length === 0) {
      if (entry.marker && isDirectoryMarker(entry.marker)) {
        emptyDirs.set(
          `${relativeName(key, options.stripPrefix)}/`,
          logicalMtime(entry.marker)
        )
      } else if (entry.marker) {
        objects.set(key, entry.marker) // a plain object that only looked like a folder
      }
      continue
    }
    for (const object of descendants) objects.set(object.key, object)
  }

  // Anything that has children is a directory, whatever its content type says.
  const hasChildren = new Set<string>()
  for (const key of objects.keys())
    for (const ancestor of ancestorKeys(key)) hasChildren.add(ancestor)

  const files: R2Object[] = []
  for (const [key, object] of objects) {
    if (hasChildren.has(key)) continue
    if (isDirectoryMarker(object))
      emptyDirs.set(
        `${relativeName(key, options.stripPrefix)}/`,
        logicalMtime(object)
      )
    else files.push(object)
  }
  if (files.length + emptyDirs.size > MAX_ARCHIVE_ENTRIES)
    throw tooManyObjects(MAX_ARCHIVE_ENTRIES)

  const entries: ZipEntry[] = [
    ...[...emptyDirs].map(([name, mtime]) => ({ name, size: 0, mtime })),
    ...files.map((object) => ({
      name: relativeName(object.key, options.stripPrefix),
      size: object.size,
      mtime: logicalMtime(object),
      open: () => openBody(env.BUCKET, object),
    })),
  ]
  const layout = zipLayout(entries)
  return {
    filename: options.filename,
    stream: zipStream(layout),
    size: layout.totalSize,
  }
}

/**
 * Zip one folder (entries relative to the folder, filename `<folder>.zip`) or one file (the entry
 * keeps the full key, filename `<file>.zip`). `key` is a normalised key.
 * Throws HttpError 404 when missing, 400 `too_many_objects` over MAX_ARCHIVE_ENTRIES.
 */
export async function archiveKey(
  env: Env,
  key: string
): Promise<ArchiveStream> {
  const stat = await new Storage(env.BUCKET).stat(key)
  if (!stat) throw notFound("路径不存在")
  return build(env, [key], {
    stripPrefix: stat.kind === "dir" ? key : null,
    filename: `${basename(key) || "archive"}.zip`,
  })
}

/**
 * Zip a multi-selection (files and folders). With `base` (the folder the selection lives in),
 * entry paths are relative to it and the filename is `<base>.zip`; without it entries keep full
 * keys and the filename is `archive.zip` (legacy POST /api/archive semantics). Missing keys are
 * skipped like before; invalid or internal keys are a 400.
 */
export async function archiveSelection(
  env: Env,
  input: { keys: readonly string[]; base?: string | null }
): Promise<ArchiveStream> {
  if (input.keys.length === 0) throw badRequest()
  const keys = [
    ...new Set(input.keys.map((raw) => expectKey(normalizeKey(raw)))),
  ]
  const rawBase = cleanPath(input.base ?? "").replace(/\/+$/, "")
  const base = rawBase ? expectKey(normalizeKey(rawBase)) : null
  return build(env, keys, {
    stripPrefix: base,
    filename: base ? `${basename(base)}.zip` : "archive.zip",
  })
}
