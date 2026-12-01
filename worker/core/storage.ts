/**
 * The R2 drive layer — the only module that knows how user data is laid out in the bucket.
 *
 * Conventions (docs/architecture.md §3.2):
 * - A directory marker is a zero-byte object at the key without trailing slash with
 *   `httpMetadata.contentType = "application/x-directory"` and `customMetadata.resourcetype =
 *   "<collection />"`. Prefix-only ("virtual") directories — children but no marker — are valid.
 * - `customMetadata.mtime` (ms since epoch) is the logical modification time and wins over
 *   `uploaded`. Copies, moves and metadata rewrites preserve it.
 * - `customMetadata.thumbnail` is a v1 thumbnail digest; every key that carries one has a ref
 *   marker at `_$flaredrive$/thumbnails/refs/{digest}/{key}`. Refs are added on copy and released
 *   on delete; a thumbnail is collected only when no ref remains (leak rather than delete).
 * - Tree operations collect the whole tree first (bounded by MAX_TREE_OBJECTS) and refuse with
 *   400 `too_many_objects` before mutating anything. Copies happen before deletes; a target is
 *   never deleted first.
 */
import {
  COLLECTION_RESOURCETYPE,
  DIRECTORY_CONTENT_TYPE,
  MAX_TREE_OBJECTS,
  META,
  R2_KEYS,
} from "@shared/constants"
import { ancestorKeys, isInternalKey } from "@shared/paths"
import { chunk, DEFAULT_CONCURRENCY, mapLimit } from "./concurrency"
import { badRequest, conflict, notFound, tooManyObjects } from "./http"

type MetadataCarrier = {
  httpMetadata?: R2HTTPMetadata
  customMetadata?: Record<string, string>
}

export function isDirectoryMarker(
  object: MetadataCarrier | null | undefined
): boolean {
  if (!object) return false
  return (
    object.customMetadata?.[META.resourcetype] === COLLECTION_RESOURCETYPE ||
    object.httpMetadata?.contentType === DIRECTORY_CONTENT_TYPE
  )
}

export function directoryMarkerOptions(
  customMetadata: Record<string, string> = {}
): R2PutOptions {
  return {
    httpMetadata: { contentType: DIRECTORY_CONTENT_TYPE },
    customMetadata: {
      ...customMetadata,
      [META.resourcetype]: COLLECTION_RESOURCETYPE,
    },
  }
}

/** Logical modification time: `customMetadata.mtime` when valid, otherwise `uploaded`. */
export function logicalMtime(object: R2Object): Date {
  const raw = object.customMetadata?.[META.mtime]
  if (raw && /^\d{1,16}$/.test(raw)) {
    const date = new Date(Number(raw))
    if (!Number.isNaN(date.getTime())) return date
  }
  return object.uploaded
}

/** Parse an mtime header/field (ms since epoch); `undefined` when absent or invalid. */
export function parseMtime(raw: string | null | undefined): number | undefined {
  if (!raw || !/^\d{1,16}$/.test(raw.trim())) return undefined
  const value = Number(raw.trim())
  return Number.isSafeInteger(value) && value > 0 ? value : undefined
}

/** WebDAV lock state never travels with a copy or move. */
const LOCK_METADATA_KEYS = [
  "lock_token",
  "lock_owner",
  "lock_scope",
  "lock_depth",
  "lock_timeout",
  "lock_expires_at",
  "lock_root",
  META.lockRecords,
]

function metadataForCopy(source: R2Object): Record<string, string> {
  const meta: Record<string, string> = { ...source.customMetadata }
  for (const key of LOCK_METADATA_KEYS) delete meta[key]
  if (!meta[META.mtime] && !isDirectoryMarker(source)) {
    meta[META.mtime] = String(source.uploaded.getTime())
  }
  return meta
}

// —— v1 thumbnails (content-addressed, ref-counted) —————————————————————————

const THUMBNAIL_DIGEST_RE = /^[a-f0-9]{16,128}$/

export function isValidThumbnailDigest(digest: unknown): digest is string {
  return typeof digest === "string" && THUMBNAIL_DIGEST_RE.test(digest)
}

export function thumbnailObjectKey(digest: string): string {
  return `${R2_KEYS.thumbnailsV1}${digest}.png`
}

export function thumbnailRefKey(digest: string, path: string): string {
  return `${R2_KEYS.thumbnailRefsV1}${digest}/${path}`
}

// —— entries ———————————————————————————————————————————————————————————————

export interface FileEntry {
  kind: "file"
  key: string
  name: string
  object: R2Object
}

export interface DirectoryEntry {
  kind: "dir"
  key: string
  name: string
  /** The marker object; for a folded file/prefix collision, the colliding object. */
  marker: R2Object | null
}

export type Entry = FileEntry | DirectoryEntry

export type StatResult =
  | { kind: "file"; key: string; object: R2Object }
  | { kind: "dir"; key: string; marker: R2Object | null }

export interface ListPage {
  entries: Entry[]
  cursor?: string
}

export interface TreeOptions {
  /** Replace an existing target. Without it an existing target is a 409. */
  overwrite?: boolean
  /** Refuse trees larger than this many objects (default MAX_TREE_OBJECTS). */
  limit?: number
}

export interface TreeResult {
  /** Objects written to the target (including the directory marker). */
  copied: number
  /** Objects removed (stale target entries plus, for moves, the source). */
  deleted: number
}

const LIST_INCLUDE: R2ListOptions["include"] = [
  "httpMetadata",
  "customMetadata",
]

function foldPage(
  listing: R2Objects,
  prefix: string,
  into: Map<string, Entry>
): void {
  for (const object of listing.objects) {
    if (isInternalKey(object.key)) continue
    const name = object.key.slice(prefix.length)
    if (!name || name.includes("/")) continue
    into.set(
      object.key,
      isDirectoryMarker(object)
        ? { kind: "dir", key: object.key, name, marker: object }
        : { kind: "file", key: object.key, name, object }
    )
  }
  for (const delimited of listing.delimitedPrefixes) {
    if (isInternalKey(delimited)) continue
    const key = delimited.replace(/\/$/, "")
    const name = key.slice(prefix.length)
    if (!name) continue
    const existing = into.get(key)
    if (existing?.kind === "dir") continue
    // A plain object and a folder with the same name fold into one directory entry (legacy).
    into.set(key, {
      kind: "dir",
      key,
      name,
      marker: existing?.kind === "file" ? existing.object : null,
    })
  }
}

export class Storage {
  readonly bucket: R2Bucket

  constructor(bucket: R2Bucket) {
    this.bucket = bucket
  }

  head(key: string): Promise<R2Object | null> {
    return this.bucket.head(key)
  }

  get(
    key: string,
    options?: R2GetOptions
  ): Promise<R2ObjectBody | R2Object | null> {
    return this.bucket.get(key, options)
  }

  /** File, directory (marker or prefix-only) or null. The root ("") is always a directory. */
  async stat(key: string): Promise<StatResult | null> {
    if (key === "") return { kind: "dir", key, marker: null }
    const head = await this.bucket.head(key)
    if (head) {
      return isDirectoryMarker(head)
        ? { kind: "dir", key, marker: head }
        : { kind: "file", key, object: head }
    }
    return (await this.hasChildren(key))
      ? { kind: "dir", key, marker: null }
      : null
  }

  async hasChildren(key: string): Promise<boolean> {
    const listing = await this.bucket.list({
      prefix: key ? `${key}/` : "",
      limit: 1,
    })
    return listing.objects.length > 0
  }

  async isDirectory(key: string): Promise<boolean> {
    return (await this.stat(key))?.kind === "dir"
  }

  /**
   * One R2 page of direct children of `prefix` (`""` or `"a/b/"`). Internal keys are skipped and
   * markers fold with delimited prefixes. `limit` is passed through to R2.
   */
  async listChildren(
    prefix: string,
    options: { cursor?: string; limit?: number } = {}
  ): Promise<ListPage> {
    const listing = await this.bucket.list({
      prefix,
      delimiter: "/",
      cursor: options.cursor,
      limit: options.limit,
      include: LIST_INCLUDE,
    })
    const entries = new Map<string, Entry>()
    foldPage(listing, prefix, entries)
    return {
      entries: [...entries.values()],
      cursor: listing.truncated ? listing.cursor : undefined,
    }
  }

  /** Every direct child of `prefix`, merged across pages. */
  async listAllChildren(prefix: string): Promise<Entry[]> {
    const entries = new Map<string, Entry>()
    let cursor: string | undefined
    do {
      const listing = await this.bucket.list({
        prefix,
        delimiter: "/",
        cursor,
        include: LIST_INCLUDE,
      })
      foldPage(listing, prefix, entries)
      cursor = listing.truncated ? listing.cursor : undefined
    } while (cursor)
    return [...entries.values()]
  }

  /**
   * Recursive walk of user objects under `prefix` (no delimiter, internal keys skipped).
   * Throws 400 `too_many_objects` once more than `limit` objects were seen; pass `Infinity` for
   * read-only scans such as usage statistics.
   */
  async *walk(
    prefix: string,
    options: { limit?: number; include?: R2ListOptions["include"] } = {}
  ): AsyncGenerator<R2Object> {
    const limit = options.limit ?? MAX_TREE_OBJECTS
    let cursor: string | undefined
    let count = 0
    do {
      const listing = await this.bucket.list({
        prefix,
        cursor,
        include: options.include ?? LIST_INCLUDE,
      })
      for (const object of listing.objects) {
        if (isInternalKey(object.key)) continue
        if (++count > limit) throw tooManyObjects(limit)
        yield object
      }
      cursor = listing.truncated ? listing.cursor : undefined
    } while (cursor)
  }

  /** All descendants of directory `dirKey` (its marker excluded), collected before any mutation. */
  async collectTree(
    dirKey: string,
    limit = MAX_TREE_OBJECTS
  ): Promise<R2Object[]> {
    const objects: R2Object[] = []
    for await (const object of this.walk(dirKey ? `${dirKey}/` : "", { limit }))
      objects.push(object)
    return objects
  }

  async putDirectoryMarker(
    key: string,
    customMetadata?: Record<string, string>
  ): Promise<R2Object> {
    return this.bucket.put(
      key,
      new Uint8Array(),
      directoryMarkerOptions(customMetadata)
    )
  }

  /** Create markers for missing ancestors of `key` (not for `key` itself). Existing objects are left alone. */
  async ensureParents(key: string): Promise<void> {
    const ancestors = ancestorKeys(key)
    if (ancestors.length === 0) return
    const heads = await mapLimit(ancestors, DEFAULT_CONCURRENCY, (ancestor) =>
      this.bucket.head(ancestor)
    )
    const missing = ancestors.filter((_, index) => heads[index] === null)
    await mapLimit(missing, DEFAULT_CONCURRENCY, (ancestor) =>
      this.putDirectoryMarker(ancestor)
    )
  }

  /**
   * mkdir semantics: `"created"` (marker written, parents too), `"directory"` (marker existed),
   * `"prefix"` (virtual directory existed) or `"file"` (a file has that key).
   */
  async ensureDirectory(
    key: string
  ): Promise<"created" | "directory" | "prefix" | "file"> {
    const head = await this.bucket.head(key)
    if (head) return isDirectoryMarker(head) ? "directory" : "file"
    if (await this.hasChildren(key)) return "prefix"
    await this.ensureParents(key)
    await this.putDirectoryMarker(key)
    return "created"
  }

  /**
   * Write a file. `mtime` (ms) is stored as the logical modification time; `ensureParents` creates
   * missing folder markers first. Returns null when an `onlyIf` precondition failed.
   */
  async putFile(
    key: string,
    body: ReadableStream | ArrayBuffer | ArrayBufferView | string | Blob | null,
    options: {
      contentType?: string
      customMetadata?: Record<string, string>
      mtime?: number
      onlyIf?: R2Conditional | Headers
      ensureParents?: boolean
    } = {}
  ): Promise<R2Object | null> {
    if (options.ensureParents) await this.ensureParents(key)
    const customMetadata = { ...options.customMetadata }
    if (options.mtime !== undefined)
      customMetadata[META.mtime] = String(options.mtime)
    const result = await this.bucket.put(key, body, {
      httpMetadata: {
        contentType: options.contentType || "application/octet-stream",
      },
      customMetadata,
      onlyIf: options.onlyIf,
    })
    if (result && isValidThumbnailDigest(customMetadata[META.thumbnail])) {
      await this.addThumbnailRef(customMetadata[META.thumbnail], key)
    }
    return result
  }

  /**
   * Metadata-only update. R2 cannot edit metadata in place, so the object is rewritten with the same
   * body — conditionally: the etag must still match and the object must not have been written since
   * `expected` (default: the version read here). A concurrent write wins and this returns null. The
   * etag alone is not enough because rewriting identical bytes keeps the same MD5 etag. The logical
   * mtime is pinned so clients do not see a phantom modification.
   */
  async rewriteMetadata(
    key: string,
    update: (meta: Record<string, string>) => Record<string, string>,
    options: { expected?: Pick<R2Object, "etag" | "uploaded"> } = {}
  ): Promise<R2Object | null> {
    const source = await this.bucket.get(key)
    if (source === null) return null
    const expected = options.expected ?? source
    const meta: Record<string, string> = { ...source.customMetadata }
    if (!meta[META.mtime] && !isDirectoryMarker(source))
      meta[META.mtime] = String(source.uploaded.getTime())
    return this.bucket.put(key, source.body, {
      httpMetadata: source.httpMetadata,
      customMetadata: update(meta),
      onlyIf: {
        etagMatches: expected.etag,
        uploadedBefore: new Date(expected.uploaded.getTime() + 1),
      },
    })
  }

  /**
   * Streaming copy of one object. Preserves HTTP metadata and the logical mtime, drops WebDAV lock
   * state, adds a v1 thumbnail ref for the target. Returns null when the source does not exist.
   */
  async copyObject(
    from: string,
    to: string,
    options: {
      customMetadata?: Record<string, string>
      httpMetadata?: R2HTTPMetadata
    } = {}
  ): Promise<R2Object | null> {
    const source = await this.bucket.get(from)
    if (source === null) return null
    const customMetadata = options.customMetadata ?? metadataForCopy(source)
    const result = await this.bucket.put(to, source.body, {
      httpMetadata: options.httpMetadata ?? source.httpMetadata,
      customMetadata,
    })
    await this.addThumbnailRef(customMetadata[META.thumbnail], to)
    return result
  }

  /** Copy one file (`overwrite` replaces an existing file; directories are refused). */
  async copyFile(
    from: string,
    to: string,
    options: { overwrite?: boolean } = {}
  ): Promise<R2Object> {
    const [source, target] = await Promise.all([
      this.bucket.head(from),
      this.bucket.head(to),
    ])
    if (!source) throw notFound("文件不存在")
    if (isDirectoryMarker(source))
      throw badRequest("只能操作文件，不能操作目录", "is_directory")
    if (target && !options.overwrite) throw conflict("目标已存在")
    if (target && isDirectoryMarker(target))
      throw conflict("目标已存在且为目录，无法覆盖")
    const result = await this.copyObject(from, to)
    if (!result) throw notFound("文件不存在")
    await this.ensureParents(to)
    return result
  }

  /** Move one file: copy, then delete the source and release its thumbnail ref. */
  async moveFile(
    from: string,
    to: string,
    options: { overwrite?: boolean } = {}
  ): Promise<R2Object> {
    const source = await this.bucket.head(from)
    const result = await this.copyFile(from, to, options)
    if (source) await this.deleteObjects([source])
    return result
  }

  /**
   * Copy (or move) a directory tree. Order: collect source and target → copy every object → write
   * the target marker → remove stale target entries (overwrite) → delete the source (move).
   */
  async copyTree(
    from: string,
    to: string,
    options: TreeOptions & { move?: boolean } = {}
  ): Promise<TreeResult> {
    if (to === from || to.startsWith(`${from}/`)) {
      throw badRequest("不能把目录移动或复制到自身内部", "invalid_path")
    }
    const limit = options.limit ?? MAX_TREE_OBJECTS
    const [sources, sourceMarker, target] = await Promise.all([
      this.collectTree(from, limit),
      this.bucket.head(from),
      this.stat(to),
    ])
    const sourceIsMarker =
      sourceMarker !== null && isDirectoryMarker(sourceMarker)
    if (!sourceIsMarker && sources.length === 0) throw notFound("目录不存在")
    if (target && !options.overwrite) throw conflict("目标已存在")

    const targets =
      target?.kind === "dir" ? await this.collectTree(to, limit) : []
    if (sources.length + targets.length > limit) throw tooManyObjects(limit)

    const written = new Set<string>()
    await mapLimit(sources, DEFAULT_CONCURRENCY, async (object) => {
      const destination = `${to}/${object.key.slice(from.length + 1)}`
      await this.copyObject(object.key, destination)
      written.add(destination)
    })

    if (sourceIsMarker) {
      await this.bucket.put(to, new Uint8Array(), {
        httpMetadata: sourceMarker.httpMetadata,
        customMetadata: metadataForCopy(sourceMarker),
      })
    } else {
      await this.putDirectoryMarker(to)
    }
    await this.ensureParents(to)

    let deleted = 0
    const stale = targets.filter((object) => !written.has(object.key))
    if (stale.length > 0) {
      await this.deleteObjects(stale)
      deleted += stale.length
    }
    if (options.move) {
      const doomed = sourceIsMarker ? [...sources, sourceMarker] : sources
      await this.deleteObjects(doomed)
      deleted += doomed.length
    }
    return { copied: sources.length + 1, deleted }
  }

  moveTree(
    from: string,
    to: string,
    options: TreeOptions = {}
  ): Promise<TreeResult> {
    return this.copyTree(from, to, { ...options, move: true })
  }

  /** Delete a directory tree (descendants and marker). Returns the number of objects removed. */
  async deleteTree(
    dirKey: string,
    options: { limit?: number } = {}
  ): Promise<number> {
    const [descendants, marker] = await Promise.all([
      this.collectTree(dirKey, options.limit ?? MAX_TREE_OBJECTS),
      this.bucket.head(dirKey),
    ])
    const doomed = marker ? [...descendants, marker] : descendants
    await this.deleteObjects(doomed)
    return doomed.length
  }

  /** Delete objects (batched ≤1000 per call) and release their v1 thumbnail refs. */
  async deleteObjects(objects: readonly R2Object[]): Promise<void> {
    if (objects.length === 0) return
    await this.deleteKeys(objects.map((object) => object.key))
    await this.releaseThumbnailRefs(objects)
  }

  /** Raw batched delete. Prefer `deleteObjects` for user data so thumbnail refs stay correct. */
  async deleteKeys(keys: readonly string[]): Promise<void> {
    for (const batch of chunk(keys, 1000)) await this.bucket.delete(batch)
  }

  async addThumbnailRef(digest: unknown, path: string): Promise<void> {
    if (!isValidThumbnailDigest(digest)) return
    await this.bucket.put(thumbnailRefKey(digest, path), "")
  }

  /** Drop the refs held by `objects`, then collect thumbnails that lost their last ref. */
  async releaseThumbnailRefs(objects: readonly R2Object[]): Promise<void> {
    const refs: string[] = []
    const digests = new Set<string>()
    for (const object of objects) {
      const digest = object.customMetadata?.[META.thumbnail]
      if (!isValidThumbnailDigest(digest)) continue
      refs.push(thumbnailRefKey(digest, object.key))
      digests.add(digest)
    }
    if (refs.length === 0) return
    await this.deleteKeys(refs)
    await mapLimit([...digests], DEFAULT_CONCURRENCY, async (digest) => {
      const remaining = await this.bucket.list({
        prefix: thumbnailRefKey(digest, ""),
        limit: 1,
      })
      if (remaining.objects.length === 0)
        await this.bucket.delete(thumbnailObjectKey(digest))
    })
  }
}
