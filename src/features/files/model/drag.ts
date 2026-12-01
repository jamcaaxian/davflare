import { create } from "zustand"
import type { ListItem } from "@shared/api"

import { enqueueUpload } from "@/features/transfers"
import { filesApi } from "@/lib/api"
import { translate } from "@/lib/i18n"
import { joinKey, parentKey } from "@/lib/paths"

import { emptyDirectories, type CollectedFiles } from "./drop"
import { isSameOrInside } from "./paste-plan"

/** Our own items being dragged (dataTransfer contents are unreadable until drop). */
export const DRAG_MIME = "application/x-davflare-items"

interface DragState {
  /** Our own items being dragged (null for files from the OS). */
  items: readonly ListItem[] | null
  /** Folder a drop would land in right now, when a drop target is under the pointer. */
  target: string | null
  set: (items: readonly ListItem[] | null) => void
  setTarget: (target: string | null) => void
}

export const useDragState = create<DragState>((set) => ({
  items: null,
  target: null,
  set: (items) => set({ items }),
  setTarget: (target) => set({ target }),
}))

if (typeof window !== "undefined") {
  // A spring-loaded folder unmounts the drag source, so its dragend never reaches React: forget
  // the drag on the next drop anywhere, or on the first pointer/key event once it is over.
  const forget = () => {
    const state = useDragState.getState()
    if (state.items || state.target)
      useDragState.setState({ items: null, target: null })
  }
  window.addEventListener("drop", () => setTimeout(forget, 0), true)
  window.addEventListener("dragend", forget, true)
  window.addEventListener("pointerdown", forget, true)
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") forget()
    },
    true
  )
}

/** True when `items` may be dropped into `folder` (not into themselves, not where they already are). */
export function canDropInto(
  items: readonly ListItem[],
  folder: string
): boolean {
  if (items.length === 0) return false
  if (items.some((item) => item.isDir && isSameOrInside(folder, item.key)))
    return false
  return !items.every((item) => parentKey(item.key) === folder)
}

function dragImage(items: readonly ListItem[]): HTMLElement {
  const element = document.createElement("div")
  element.className =
    "fixed top-[-1000px] left-0 flex items-center gap-2 rounded-full bg-popover py-1.5 pr-3.5 pl-1.5 text-sm font-medium text-popover-foreground shadow-float ring-1 ring-foreground/10"
  const badge = document.createElement("span")
  badge.className =
    "flex h-6 min-w-6 items-center justify-center rounded-full bg-brand px-1.5 text-xs font-semibold text-brand-foreground tabular-nums"
  badge.textContent = String(items.length)
  const label = document.createElement("span")
  label.className = "max-w-56 truncate"
  label.textContent =
    items.length === 1
      ? items[0].name
      : translate("files.dragCount", { count: items.length })
  element.append(badge, label)
  document.body.append(element)
  return element
}

export function startItemDrag(
  event: React.DragEvent,
  items: readonly ListItem[]
) {
  useDragState.getState().set(items)
  const transfer = event.dataTransfer
  transfer.effectAllowed = "copyMove"
  transfer.setData(DRAG_MIME, JSON.stringify(items.map((item) => item.key)))
  transfer.setData("text/plain", items.map((item) => item.key).join("\n"))
  const image = dragImage(items)
  transfer.setDragImage(image, 18, 18)
  requestAnimationFrame(() => image.remove())
}

export function endItemDrag() {
  useDragState.setState({ items: null, target: null })
}

/** Hands dropped files to the transfer queue and creates folders that came in empty. */
export function uploadCollected(folder: string, collected: CollectedFiles) {
  if (collected.files.length) {
    enqueueUpload({
      folder,
      files: collected.files,
      relativePaths: collected.relativePaths,
    })
  }
  for (const directory of emptyDirectories(collected)) {
    void filesApi.mkdir(joinKey(folder, directory)).catch(() => undefined)
  }
}
