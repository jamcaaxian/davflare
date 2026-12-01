/**
 * Every write the browser performs, with optimistic cache edits, rollback, and toasts that say
 * exactly what happened (with Undo where it exists). Actions call these; they never throw.
 */
import type { InfiniteData, QueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import type {
  ListItem,
  ListResponse,
  TrashRestoreResponse,
  TrashSoftDeleteResponse,
  UploadResponse,
} from "@shared/api"

import { meQueryKey } from "@/features/auth"
import { apiJson, filesApi, isApiError } from "@/lib/api"
import { translate } from "@/lib/i18n"
import { basename, joinKey, parentKey } from "@/lib/paths"

import { folderQueryKey } from "../hooks/use-folder"
import { planPaste, type ClipboardOp } from "./paste-plan"
import { usePins, useRecent } from "./stores"

/* ---------------------------------------------------------------------------------------------- */
/* Query client (bound once by <FilesHost/>, which the shell mounts).                              */

let boundClient: QueryClient | null = null

export function bindQueryClient(client: QueryClient) {
  boundClient = client
}

function client(): QueryClient {
  if (!boundClient)
    throw new Error("files: query client not bound (is <FilesHost/> mounted?)")
  return boundClient
}

export function currentUser(): string {
  return (
    client().getQueryData<{ username?: string } | null>(meQueryKey)?.username ??
    ""
  )
}

type FolderData = InfiniteData<ListResponse, string | undefined>

interface FolderEdit {
  remove?: ReadonlySet<string>
  replace?: ReadonlyMap<string, ListItem>
  add?: readonly ListItem[]
}

/** Applies `edit` to a cached folder listing. Returns the rollback. */
function editFolder(folder: string, edit: FolderEdit): () => void {
  const key = folderQueryKey(folder)
  const previous = client().getQueryData<FolderData>(key)
  if (!previous) return () => {}
  void client().cancelQueries({ queryKey: key })
  const pages = previous.pages.map((page, index) => {
    let items = page.items
    if (edit.remove) items = items.filter((item) => !edit.remove!.has(item.key))
    if (edit.replace)
      items = items.map((item) => edit.replace!.get(item.key) ?? item)
    if (index === 0 && edit.add?.length) {
      const present = new Set(items.map((item) => item.key))
      items = [...items, ...edit.add.filter((item) => !present.has(item.key))]
    }
    return { ...page, items }
  })
  client().setQueryData<FolderData>(key, { ...previous, pages })
  return () => client().setQueryData(key, previous)
}

function refresh(folders: Iterable<string>) {
  for (const folder of new Set(folders)) {
    void client().invalidateQueries({ queryKey: folderQueryKey(folder) })
  }
  // Child counts shown on folder cards change with any write.
  void client().invalidateQueries({ queryKey: ["counts"] })
  void client().invalidateQueries({ queryKey: ["usage"] })
}

function folderLabel(folder: string): string {
  return folder ? basename(folder) : translate("files.root")
}

function errorMessage(error: unknown, name?: string): string {
  if (isApiError(error)) {
    if (error.status === 409 && name)
      return translate("files.conflict", { name })
    if (error.isNetwork) return translate("common.networkError")
    return error.message
  }
  return translate("common.unknownError")
}

interface Outcome<T> {
  ok: Array<{ item: T }>
  failed: Array<{ item: T; error: unknown }>
}

/** Runs `worker` over `items` with bounded concurrency, collecting failures instead of throwing. */
export async function runAll<T>(
  items: readonly T[],
  worker: (item: T) => Promise<unknown>,
  concurrency = 4
): Promise<Outcome<T>> {
  const outcome: Outcome<T> = { ok: [], failed: [] }
  let next = 0
  const lane = async () => {
    while (next < items.length) {
      const item = items[next++]
      try {
        await worker(item)
        outcome.ok.push({ item })
      } catch (error) {
        outcome.failed.push({ item, error })
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, lane)
  )
  return outcome
}

function reportFailures<T extends { name: string }>(
  failed: Outcome<T>["failed"]
) {
  if (failed.length === 0) return
  if (failed.length === 1) {
    toast.error(errorMessage(failed[0].error, failed[0].item.name))
    return
  }
  const names = failed
    .slice(0, 3)
    .map((entry) => entry.item.name)
    .join("、")
  toast.error(
    translate("files.partialFailure", { count: failed.length, names })
  )
}

/* ---------------------------------------------------------------------------------------------- */
/* Create                                                                                          */

function placeholderItem(key: string, isDir: boolean, size = 0): ListItem {
  const now = new Date().toISOString()
  return {
    key,
    name: basename(key),
    size,
    isDir,
    uploaded: isDir ? null : now,
    updated: isDir ? null : now,
    etag: null,
    mtime: now,
  }
}

export async function createFolder(
  folder: string,
  name: string
): Promise<string | null> {
  const key = joinKey(folder, name)
  const rollback = editFolder(folder, { add: [placeholderItem(key, true)] })
  try {
    await filesApi.mkdir(key)
    refresh([folder])
    return key
  } catch (error) {
    rollback()
    toast.error(errorMessage(error, name))
    return null
  }
}

/** Saves a new text file (never overwrites: a taken name becomes `name (2).txt`). */
export async function createTextFile(
  folder: string,
  name: string,
  text: string
): Promise<ListItem | null> {
  try {
    const response = await apiJson<UploadResponse>("/api/upload", {
      method: "POST",
      query: { path: folder ? `${folder}/` : "" },
      headers: {
        "X-File-Name": encodeURIComponent(name),
        "Content-Type": "text/plain; charset=utf-8",
      },
      body: new Blob([text], { type: "text/plain;charset=utf-8" }),
    })
    refresh([folder])
    toast.success(translate("files.textSaved", { name: response.name }))
    return placeholderItem(response.key, false, response.size)
  } catch (error) {
    toast.error(errorMessage(error, name))
    return null
  }
}

/* ---------------------------------------------------------------------------------------------- */
/* Rename / move / copy                                                                            */

function remapLocalState(from: string, to: string) {
  const user = currentUser()
  usePins.getState().remap(user, from, to)
  useRecent.getState().remap(user, from, to)
}

function forgetLocalState(keys: readonly string[]) {
  const user = currentUser()
  usePins.getState().forget(user, keys)
  useRecent.getState().forget(user, keys)
}

export async function renameItem(
  item: ListItem,
  name: string
): Promise<boolean> {
  const folder = parentKey(item.key)
  const to = joinKey(folder, name)
  if (to === item.key) return true
  const rollback = editFolder(folder, {
    replace: new Map([[item.key, { ...item, key: to, name }]]),
  })
  try {
    await filesApi.rename({ from: item.key, to })
    remapLocalState(item.key, to)
    refresh([folder])
    return true
  } catch (error) {
    rollback()
    toast.error(errorMessage(error, name))
    return false
  }
}

/** Moves items into `target`. Items already there and folders moved into themselves are skipped. */
export async function moveItems(
  items: readonly ListItem[],
  target: string
): Promise<boolean> {
  const plan = planPaste({
    keys: items.map((item) => item.key),
    folder: target,
    op: "cut",
    existingNames: new Set(),
    directories: new Set(
      items.filter((item) => item.isDir).map((item) => item.key)
    ),
  })
  if (plan.invalid.length) toast.error(translate("files.cannotMoveIntoSelf"))
  if (plan.steps.length === 0) return plan.invalid.length === 0

  const byKey = new Map(items.map((item) => [item.key, item]))
  const sources = new Set(plan.steps.map((step) => parentKey(step.from)))
  const rollbacks = [...sources].map((folder) =>
    editFolder(folder, { remove: new Set(plan.steps.map((step) => step.from)) })
  )

  const outcome = await runAll(
    plan.steps,
    (step) => filesApi.rename({ from: step.from, to: step.to }),
    3
  )
  for (const { item: step } of outcome.ok) remapLocalState(step.from, step.to)
  if (outcome.failed.length && outcome.ok.length === 0)
    for (const rollback of rollbacks) rollback()
  refresh([...sources, target])

  if (outcome.ok.length) {
    toast.success(
      translate("files.moved", {
        count: outcome.ok.length,
        folder: folderLabel(target),
      })
    )
  }
  reportFailures(
    outcome.failed.map(({ item: step, error }) => ({
      item: byKey.get(step.from) ?? placeholderItem(step.from, false),
      error,
    }))
  )
  return outcome.failed.length === 0
}

async function copyTreeClientSide(from: string, to: string): Promise<void> {
  await filesApi.mkdir(to)
  const listing = await filesApi.list({ path: from })
  const outcome = await runAll(
    listing.items,
    (child) =>
      child.isDir
        ? copyTreeClientSide(child.key, joinKey(to, child.name))
        : filesApi.copy({ from: child.key, to: joinKey(to, child.name) }),
    3
  )
  if (outcome.failed.length) throw outcome.failed[0].error
}

/** Copies one entry; folders use the server's tree copy when it has one, else walk client-side. */
export async function copyEntry(
  item: Pick<ListItem, "key" | "isDir">,
  to: string
): Promise<void> {
  if (!item.isDir) {
    await filesApi.copy({ from: item.key, to })
    return
  }
  try {
    await filesApi.copy({ from: item.key, to })
  } catch (error) {
    if (isApiError(error) && (error.status === 400 || error.status === 404)) {
      await copyTreeClientSide(item.key, to)
      return
    }
    throw error
  }
}

async function namesIn(folder: string): Promise<Set<string>> {
  const cached = client().getQueryData<FolderData>(folderQueryKey(folder))
  if (cached && !cached.pages[cached.pages.length - 1]?.nextCursor) {
    return new Set(
      cached.pages.flatMap((page) => page.items.map((item) => item.name))
    )
  }
  const listing = await filesApi.list({ path: folder })
  return new Set(listing.items.map((item) => item.name))
}

/** Copies items into `target`, renaming to `name (2)` where a name is taken. */
export async function copyItems(
  items: readonly ListItem[],
  target: string
): Promise<boolean> {
  let existing: Set<string>
  try {
    existing = await namesIn(target)
  } catch (error) {
    toast.error(errorMessage(error))
    return false
  }
  const plan = planPaste({
    keys: items.map((item) => item.key),
    folder: target,
    op: "copy",
    existingNames: existing,
    directories: new Set(
      items.filter((item) => item.isDir).map((item) => item.key)
    ),
  })
  if (plan.invalid.length) toast.error(translate("files.cannotMoveIntoSelf"))
  if (plan.steps.length === 0) return false

  const byKey = new Map(items.map((item) => [item.key, item]))
  const toastId =
    plan.steps.length > 3
      ? toast.loading(translate("files.working", { count: plan.steps.length }))
      : undefined
  const outcome = await runAll(
    plan.steps,
    (step) => copyEntry(byKey.get(step.from)!, step.to),
    3
  )
  if (toastId !== undefined) toast.dismiss(toastId)
  refresh([target])
  if (outcome.ok.length) {
    toast.success(
      translate("files.copied", {
        count: outcome.ok.length,
        folder: folderLabel(target),
      })
    )
  }
  reportFailures(
    outcome.failed.map(({ item: step, error }) => ({
      item: byKey.get(step.from)!,
      error,
    }))
  )
  return outcome.failed.length === 0
}

/** Pastes clipboard keys into `folder` (cut → move, copy → copy). */
export async function pasteInto(
  folder: string,
  op: ClipboardOp,
  keys: readonly string[],
  directories: readonly string[]
) {
  const dirs = new Set(directories)
  const items = keys.map((key) => ({ ...placeholderItem(key, dirs.has(key)) }))
  return op === "cut" ? moveItems(items, folder) : copyItems(items, folder)
}

/* ---------------------------------------------------------------------------------------------- */
/* Delete                                                                                          */

async function restore(
  trashKeys: readonly string[],
  folders: Iterable<string>,
  label: { count: number; name: string }
) {
  try {
    const results = await apiJson<TrashRestoreResponse>("/api/trash", {
      method: "POST",
      query: { action: "restore" },
      json: { trashKeys },
    })
    refresh(folders)
    void client().invalidateQueries({ queryKey: ["trash"] })
    if (results.some((result) => result.status !== "restored"))
      toast.error(translate("files.restoreFailed"))
    else toast.success(translate("files.restored", label))
  } catch {
    toast.error(translate("files.restoreFailed"))
  }
}

/** Moves items to the trash; the toast offers Undo (restores from the trash). */
export async function trashItems(items: readonly ListItem[]): Promise<boolean> {
  if (items.length === 0) return true
  const folders = new Set(items.map((item) => parentKey(item.key)))
  const keys = new Set(items.map((item) => item.key))
  const rollbacks = [...folders].map((folder) =>
    editFolder(folder, { remove: keys })
  )
  try {
    const response = await apiJson<TrashSoftDeleteResponse>("/api/trash", {
      method: "POST",
      json: { keys: [...keys] },
    })
    const trashKeys = response.results.map((result) => result.id)
    forgetLocalState([...keys])
    refresh(folders)
    void client().invalidateQueries({ queryKey: ["trash"] })
    const label = { count: items.length, name: items[0].name }
    toast(translate("files.trashed", label), {
      action: {
        label: translate("files.undo"),
        onClick: () => void restore(trashKeys, folders, label),
      },
      duration: 8000,
    })
    return true
  } catch (error) {
    for (const rollback of rollbacks) rollback()
    toast.error(errorMessage(error))
    return false
  }
}

export async function deletePermanently(
  items: readonly ListItem[]
): Promise<boolean> {
  const folders = new Set(items.map((item) => parentKey(item.key)))
  const keys = new Set(items.map((item) => item.key))
  const rollbacks = [...folders].map((folder) =>
    editFolder(folder, { remove: keys })
  )
  const outcome = await runAll(
    items,
    (item) => filesApi.remove(item.key, { soft: false }),
    3
  )
  if (outcome.ok.length === 0) for (const rollback of rollbacks) rollback()
  forgetLocalState(outcome.ok.map(({ item }) => item.key))
  refresh(folders)
  if (outcome.ok.length) {
    toast.success(
      translate("files.deleted", {
        count: outcome.ok.length,
        name: outcome.ok[0].item.name,
      })
    )
  }
  reportFailures(outcome.failed)
  return outcome.failed.length === 0
}
