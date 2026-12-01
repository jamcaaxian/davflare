import type { ListItem } from "@shared/api"

import { createDialogStore } from "@/lib/dialog-store"

import { useInspector } from "../../model/stores"

/** Each payload carries a nonce so reopening for the same target remounts the dialog fresh. */
let nonce = 0
const next = () => ++nonce

export type NameDialogPayload =
  | { mode: "new-folder"; folder: string; nonce: number }
  | { mode: "rename"; item: ListItem; nonce: number }

export const nameDialog = createDialogStore<NameDialogPayload>()
export const textFileDialog = createDialogStore<{
  folder: string
  nonce: number
}>()
export const folderPickerDialog = createDialogStore<{
  mode: "move" | "copy"
  items: readonly ListItem[]
  /** Folder the items live in (the picker starts there). */
  from: string
  nonce: number
}>()
export const deleteDialog = createDialogStore<{
  items: readonly ListItem[]
  nonce: number
}>()

export function openNewFolderDialog(folder: string) {
  nameDialog.open({ mode: "new-folder", folder, nonce: next() })
}

export function openRenameDialog(item: ListItem) {
  nameDialog.open({ mode: "rename", item, nonce: next() })
}

export function openTextFileDialog(folder: string) {
  textFileDialog.open({ folder, nonce: next() })
}

export function openMoveDialog(items: readonly ListItem[], from: string) {
  folderPickerDialog.open({ mode: "move", items, from, nonce: next() })
}

export function openCopyDialog(items: readonly ListItem[], from: string) {
  folderPickerDialog.open({ mode: "copy", items, from, nonce: next() })
}

export function confirmDeletePermanently(items: readonly ListItem[]) {
  deleteDialog.open({ items, nonce: next() })
}

/** Details for `item` (docked panel in the browser, drawer elsewhere). */
export function openInspector(item: ListItem | null) {
  useInspector.getState().show(item)
}
