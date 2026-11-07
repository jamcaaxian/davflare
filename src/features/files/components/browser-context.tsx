import * as React from "react"
import type { ListItem } from "@shared/api"

import type { FileActionContext } from "@/lib/file-actions"

/**
 * What items in a view can do. One stable object per browser (handlers read the latest state
 * through refs), so memoised cards only re-render when their own flags change.
 */
export interface ItemInteraction {
  onClick: (item: ListItem, event: React.MouseEvent<HTMLElement>) => void
  onDoubleClick: (item: ListItem, event: React.MouseEvent<HTMLElement>) => void
  /** The round check on a tile/row: toggles without modifiers. */
  onToggle: (item: ListItem) => void
  onFocus: (item: ListItem) => void
  onDragStart: (item: ListItem, event: React.DragEvent<HTMLElement>) => void
  onDragEnd: () => void
  /** Context for menus opened from an item (the selection when the item is part of it). */
  menuContext: (item: ListItem) => FileActionContext
  /** Selects `item` alone unless it is already part of the selection (before a menu opens). */
  prepareMenu: (item: ListItem) => void
  /** Drag only with a fine pointer; touch drags scroll. */
  canDrag: boolean
}

const InteractionContext = React.createContext<ItemInteraction | null>(null)

export const ItemInteractionProvider = InteractionContext.Provider

export function useItemInteraction(): ItemInteraction | null {
  return React.useContext(InteractionContext)
}

/** Per-item flags (primitives, so memo works). */
export interface ItemFlags {
  selected?: boolean
  focused?: boolean
  /** On the in-app clipboard as "cut" (rendered dimmed). */
  cut?: boolean
  /** Touch selection mode: checks are always visible and taps toggle. */
  selecting?: boolean
}

/** Folder → direct child count (lazy, may be missing). */
export const FolderCountsContext = React.createContext<Readonly<Record<string, number>>>({})

export function useFolderCount(key: string): number | undefined {
  return React.useContext(FolderCountsContext)[key]
}
