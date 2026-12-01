import type { ListItem } from "@shared/api"

import { openPreview } from "@/features/media"
import { parentKey } from "@/lib/paths"

import { currentUser } from "./operations"
import { useRecent } from "./stores"

/**
 * Navigation from outside React (file actions, palette results). <FilesHost/> binds the router.
 */
export interface FolderTarget {
  folder: string
  /** Opens this file in the lightbox once the folder has loaded. */
  preview?: string
  /** Selects and scrolls to this item once the folder has loaded. */
  reveal?: string
}

/** `/files/a/b` → `a/b` (decoded); "" for the root and for any other page. */
export function folderFromPathname(pathname: string): string {
  if (pathname !== "/files" && !pathname.startsWith("/files/")) return ""
  return pathname
    .slice("/files".length)
    .split("/")
    .filter(Boolean)
    .map((segment) => {
      try {
        return decodeURIComponent(segment)
      } catch {
        return segment
      }
    })
    .join("/")
}

/** The folder on screen, for actions run from outside the browser (palette, shell). */
export function currentFolder(): string {
  return typeof window === "undefined"
    ? ""
    : folderFromPathname(window.location.pathname)
}

let navigator: ((target: FolderTarget) => void) | null = null
let pendingReveal: { folder: string; key: string } | null = null
const revealListeners = new Set<() => void>()

export function bindNavigator(next: (target: FolderTarget) => void) {
  navigator = next
}

export function goToFolder(target: FolderTarget) {
  if (target.reveal) {
    pendingReveal = { folder: target.folder, key: target.reveal }
    for (const listener of revealListeners) listener()
  }
  navigator?.(target)
}

/** The item waiting to be revealed in `folder`, if any. */
export function peekPendingReveal(folder: string): string | null {
  return pendingReveal && pendingReveal.folder === folder
    ? pendingReveal.key
    : null
}

/** Called once the browser has revealed (or given up on) `key`. */
export function clearPendingReveal(key: string) {
  if (pendingReveal?.key === key) pendingReveal = null
}

/** Notified when a reveal is requested (the folder on screen may be the target already). */
export function onRevealRequest(listener: () => void): () => void {
  revealListeners.add(listener)
  return () => revealListeners.delete(listener)
}

/** Remembers `item` in Recent (this device, the signed-in user). */
export function recordRecent(item: ListItem) {
  useRecent.getState().record(currentUser(), item)
}

/** "Open": folders navigate, files open the lightbox with their siblings. Both go to Recent. */
export function openItem(
  item: ListItem,
  options: { siblings?: readonly ListItem[]; origin?: HTMLElement | null } = {}
) {
  recordRecent(item)
  if (item.isDir) {
    goToFolder({ folder: item.key })
    return
  }
  openPreview({
    item,
    items: (options.siblings ?? [item]).filter((candidate) => !candidate.isDir),
    folder: parentKey(item.key),
    origin: options.origin,
  })
}
