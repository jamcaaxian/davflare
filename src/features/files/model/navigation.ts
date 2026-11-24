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
  return typeof window === "undefined" ? "" : folderFromPathname(window.location.pathname)
}

let navigator: ((target: FolderTarget) => void) | null = null
let pendingReveal: { folder: string; key: string } | null = null

export function bindNavigator(next: (target: FolderTarget) => void) {
  navigator = next
}

export function goToFolder(target: FolderTarget) {
  if (target.reveal) pendingReveal = { folder: target.folder, key: target.reveal }
  navigator?.(target)
}

/** The item to reveal in `folder` (consumed once). */
export function takePendingReveal(folder: string): string | null {
  if (!pendingReveal || pendingReveal.folder !== folder) return null
  const key = pendingReveal.key
  pendingReveal = null
  return key
}

/** "Open": folders navigate, files open the lightbox with their siblings. Both go to Recent. */
export function openItem(
  item: ListItem,
  options: { siblings?: readonly ListItem[]; origin?: HTMLElement | null } = {}
) {
  useRecent.getState().record(currentUser(), item)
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
