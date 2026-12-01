/**
 * File operations behind the Open API (and MCP): mkdir, rename/move, copy, delete, backup, counts,
 * upload naming. Inputs are normalised keys (shared/paths.ts); errors are HttpErrors carrying the
 * legacy status codes and messages (docs/API.md, legacy/functions/api/*.ts). Listing, stat and
 * opening a file live in ./browse.ts, search in ./search.ts.
 */
import type {
  BackupResponse,
  CopyResponse,
  DeleteResponse,
  MkdirResponse,
  RenameResponse,
} from "@shared/api/files"
import {
  basename,
  isInternalKey,
  normalizeFileKey,
  parentKey,
  splitNameExt,
  uniqueName,
} from "@shared/paths"
import { mapLimit } from "../../core/concurrency"
import { badRequest, conflict, expectKey, notFound } from "../../core/http"
import { Storage } from "../../core/storage"
import type { Env } from "../../env"
import { softDelete } from "../trash"

export {
  compareListNames,
  DIRECTORY_DOWNLOAD,
  listFolder,
  openFile,
  statEntry,
  toListItem,
  type ListFolderInput,
} from "./browse"
export {
  searchLimit,
  searchObjects,
  type SearchInput,
  type SearchMatch,
} from "./search"

/** `POST /api/mkdir`: 201 created (parents too), 200 when it already exists, 409 when a file has the key. */
export async function makeDirectory(
  env: Env,
  key: string
): Promise<{ status: 200 | 201; body: MkdirResponse }> {
  const result = await new Storage(env.BUCKET).ensureDirectory(key)
  if (result === "file") throw conflict("同名文件已存在，无法创建目录")
  if (result === "created") return { status: 201, body: { key, created: true } }
  return { status: 200, body: { key, created: false, existed: result } }
}

export interface MoveInput {
  from: string
  to: string
  overwrite: boolean
}

/** Validate raw `from`/`to` of `/api/rename` and `/api/copy` (legacy messages). */
export function parseMoveInput(
  fromRaw: string | null | undefined,
  toRaw: string | null | undefined,
  overwrite: boolean
): MoveInput {
  if (!fromRaw) throw badRequest("缺少 from 参数", "missing_path")
  const from = expectKey(normalizeFileKey(fromRaw))
  if (!toRaw) throw badRequest("缺少 to 参数", "missing_path")
  const to = expectKey(normalizeFileKey(toRaw))
  if (from === to) throw badRequest("from 与 to 不能相同")
  return { from, to, overwrite }
}

/**
 * Rename or move a file or a directory tree (`POST /api/rename`). Files honour `overwrite` (never onto
 * a directory); directories never overwrite and never move into themselves. Trees are copied first
 * and only then removed (Storage.moveTree), bounded by MAX_TREE_OBJECTS.
 */
export async function renameEntry(
  env: Env,
  input: MoveInput
): Promise<RenameResponse> {
  const storage = new Storage(env.BUCKET)
  const source = await storage.stat(input.from)
  if (!source) throw notFound("文件不存在")

  if (source.kind === "file") {
    const target = await storage.stat(input.to)
    if (target?.kind === "dir") throw conflict("目标已存在且为目录")
    if (target && !input.overwrite) throw conflict("目标已存在")
    await storage.moveFile(input.from, input.to, { overwrite: input.overwrite })
    return { from: input.from, to: input.to }
  }

  if (input.overwrite) throw badRequest("目录移动不支持 overwrite")
  if (input.to === input.from || input.to.startsWith(`${input.from}/`)) {
    throw badRequest("目标目录不能是源目录自身或其子路径")
  }
  if (await storage.stat(input.to)) throw conflict("目标目录已存在")
  await storage.moveTree(input.from, input.to)
  return { from: input.from, to: input.to, kind: "directory" }
}

/** Copy one file (`POST /api/copy`; directories are refused like before). */
export async function copyEntry(
  env: Env,
  input: MoveInput
): Promise<CopyResponse> {
  if (input.to.startsWith(`${input.from}/`))
    throw badRequest("to 不能位于 from 内部")
  const storage = new Storage(env.BUCKET)
  // Storage.copyFile catches files and markers; a prefix-only folder at the target is a folder too.
  if (await storage.hasChildren(input.to))
    throw conflict("目标已存在且为目录，无法覆盖")
  await storage.copyFile(input.from, input.to, { overwrite: input.overwrite })
  return { from: input.from, to: input.to, copied: true }
}

/** `DELETE /api/delete`: hard delete of a file or a tree, or (`soft`) a move into the trash. */
export async function deleteEntry(
  env: Env,
  key: string,
  options: { soft: boolean }
): Promise<DeleteResponse> {
  const storage = new Storage(env.BUCKET)
  const stat = await storage.stat(key)
  if (!stat) throw notFound("文件不存在")
  if (options.soft) {
    const [result] = await softDelete(env, [key])
    return { key, deleted: true, soft: true, trashKey: result!.trashKey }
  }
  if (stat.kind === "file") {
    await storage.deleteObjects([stat.object])
    return { key, deleted: true }
  }
  await storage.deleteTree(key)
  return { key, deleted: true, kind: "directory" }
}

/** `20260107T080910` (UTC) — the suffix `/api/backup` appends. */
export function formatConflictStamp(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0")
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  )
}

/** `folder/notes.txt` → `folder/notes.conflict-<stamp>.txt`. */
export function conflictBackupKey(fromKey: string, date = new Date()): string {
  const parent = parentKey(fromKey)
  const { stem, ext } = splitNameExt(basename(fromKey))
  return `${parent ? `${parent}/` : ""}${stem}.conflict-${formatConflictStamp(date)}${ext}`
}

const BACKUP_SEQUENCE_MAX = 99

/** First free name: the stamp, then `-2` … `-99`, then a millisecond timestamp (legacy). */
async function firstFreeKey(
  storage: Storage,
  candidates: (index: number) => string
): Promise<string> {
  for (let index = 1; index <= BACKUP_SEQUENCE_MAX; index++) {
    const candidate = candidates(index)
    if (!(await storage.stat(candidate))) return candidate
  }
  return candidates(0)
}

/**
 * `POST /api/backup`: rename the remote copy out of the way before a sync client overwrites it.
 * Files become `name.conflict-<UTC>.ext` (`-2`… on collisions), folders `name.conflict-<UTC>`.
 */
export async function backupEntry(
  env: Env,
  from: string,
  now = new Date()
): Promise<BackupResponse> {
  const storage = new Storage(env.BUCKET)
  const source = await storage.stat(from)
  if (!source) throw notFound("文件不存在")

  if (source.kind === "file") {
    const base = conflictBackupKey(from, now)
    const parent = parentKey(base)
    const { stem, ext } = splitNameExt(basename(base))
    const prefix = parent ? `${parent}/` : ""
    const to = await firstFreeKey(storage, (index) =>
      index === 1
        ? base
        : `${prefix}${stem}-${index === 0 ? Date.now() : index}${ext}`
    )
    await storage.moveFile(from, to, { overwrite: false })
    return { from, to }
  }

  const base = `${from}.conflict-${formatConflictStamp(now)}`
  const to = await firstFreeKey(storage, (index) =>
    index === 1 ? base : `${base}-${index === 0 ? Date.now() : index}`
  )
  await storage.moveTree(from, to)
  return { from, to, kind: "directory" }
}

/** Direct children per folder (markers and prefix-only folders fold into one entry). */
async function countDirectChildren(
  bucket: R2Bucket,
  key: string
): Promise<number> {
  const prefix = `${key}/`
  const names = new Set<string>()
  let cursor: string | undefined
  do {
    const listing = await bucket.list({ prefix, delimiter: "/", cursor })
    for (const object of listing.objects) {
      if (!isInternalKey(object.key) && object.key.length > prefix.length)
        names.add(object.key.slice(prefix.length))
    }
    for (const delimited of listing.delimitedPrefixes) {
      if (!isInternalKey(delimited))
        names.add(delimited.slice(prefix.length).replace(/\/$/, ""))
    }
    cursor = listing.truncated ? listing.cursor : undefined
  } while (cursor)
  return names.size
}

export const MAX_COUNT_PATHS = 100

/** `POST /api/counts`: missing folders count 0; a failing folder is left out (the UI keeps a placeholder). */
export async function countChildren(
  env: Env,
  keys: readonly string[]
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {}
  await mapLimit(keys.slice(0, MAX_COUNT_PATHS), 6, async (key) => {
    try {
      counts[key] = await countDirectChildren(env.BUCKET, key)
    } catch {
      // skipped
    }
  })
  return counts
}

/**
 * Names sent by scripts. davflare-cli percent-encodes `X-File-Name` (Node ByteString headers): a name
 * is decoded once only when re-encoding gives the same text, so a literal `%2e` stays as typed.
 * Only the last path segment survives; control characters are stripped.
 */
export function sanitizeUploadName(raw: string): string {
  let decoded = raw
  try {
    const once = decodeURIComponent(raw)
    if (encodeURIComponent(once) === raw) decoded = once
  } catch {
    decoded = raw
  }
  const last = decoded.replace(/\\/g, "/").split("/").pop() ?? ""
  // eslint-disable-next-line no-control-regex
  return last.replace(/[\u0000-\u001f\u007f]/g, "").trim()
}

export interface UploadTarget {
  key: string
  name: string
  overwritten: boolean
}

/**
 * Where a single upload lands. `folder` is a listing prefix (`""` or `"a/b/"`). With `overwrite` the
 * name is kept (never over a folder: 409); otherwise a taken name becomes `name (2).ext`.
 */
export async function resolveUploadTarget(
  env: Env,
  folder: string,
  name: string,
  overwrite: boolean
): Promise<UploadTarget> {
  const storage = new Storage(env.BUCKET)
  let finalName = name
  let overwritten = false
  if (overwrite) {
    const existing = await storage.stat(`${folder}${name}`)
    if (existing?.kind === "dir") throw conflict("目标已存在且为目录，无法覆盖")
    overwritten = existing !== null
  } else {
    const taken = new Set(
      (await storage.listAllChildren(folder)).map((entry) => entry.name)
    )
    finalName = uniqueName(name, taken)
  }
  const key = `${folder}${finalName}`
  if (isInternalKey(key)) throw badRequest("禁止写入内部目录", "internal_path")
  return { key, name: finalName, overwritten }
}
