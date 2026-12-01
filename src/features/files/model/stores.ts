import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"
import type { ListItem } from "@shared/api"

import { safeStorage } from "@/lib/storage"

import type { ClipboardOp } from "./paste-plan"

/** Rewrites `key` when it is `from` or inside it (a rename/move of `from` to `to`). */
export function remapKey(key: string, from: string, to: string): string {
  if (key === from) return to
  if (key.startsWith(`${from}/`)) return `${to}${key.slice(from.length)}`
  return key
}

/* ---------------------------------------------------------------------------------------------- */
/* Quick access: pinned folders, per signed-in user, on this device.                               */

interface PinsState {
  byUser: Record<string, string[]>
  toggle: (user: string, key: string) => void
  remove: (user: string, key: string) => void
  /** Keeps pins pointing at folders that were renamed or moved. */
  remap: (user: string, from: string, to: string) => void
  /** Drops pins of deleted folders. */
  forget: (user: string, keys: readonly string[]) => void
}

export const usePins = create<PinsState>()(
  persist(
    (set) => ({
      byUser: {},
      toggle: (user, key) =>
        set((state) => {
          const pins = state.byUser[user] ?? []
          const next = pins.includes(key)
            ? pins.filter((pin) => pin !== key)
            : [...pins, key]
          return { byUser: { ...state.byUser, [user]: next } }
        }),
      remove: (user, key) =>
        set((state) => ({
          byUser: {
            ...state.byUser,
            [user]: (state.byUser[user] ?? []).filter((pin) => pin !== key),
          },
        })),
      remap: (user, from, to) =>
        set((state) => ({
          byUser: {
            ...state.byUser,
            [user]: (state.byUser[user] ?? []).map((pin) =>
              remapKey(pin, from, to)
            ),
          },
        })),
      forget: (user, keys) =>
        set((state) => ({
          byUser: {
            ...state.byUser,
            [user]: (state.byUser[user] ?? []).filter(
              (pin) =>
                !keys.some((key) => pin === key || pin.startsWith(`${key}/`))
            ),
          },
        })),
    }),
    {
      name: "davflare.pins",
      version: 1,
      storage: createJSONStorage(() => safeStorage),
      partialize: ({ byUser }) => ({ byUser }),
    }
  )
)

const NO_PINS: readonly string[] = []

export function usePinnedFolders(user: string): readonly string[] {
  return usePins((state) => state.byUser[user] ?? NO_PINS)
}

export function isPinned(user: string, key: string): boolean {
  return (usePins.getState().byUser[user] ?? []).includes(key)
}

/* ---------------------------------------------------------------------------------------------- */
/* Recent: files and folders opened lately, per user, on this device.                             */

export type RecentEntry = Pick<
  ListItem,
  | "key"
  | "name"
  | "isDir"
  | "size"
  | "etag"
  | "uploaded"
  | "updated"
  | "contentType"
  | "thumbnail"
  | "mtime"
> & { openedAt: number }

const RECENT_LIMIT = 60

interface RecentState {
  byUser: Record<string, RecentEntry[]>
  record: (user: string, item: ListItem, at?: number) => void
  remove: (user: string, key: string) => void
  clear: (user: string) => void
  remap: (user: string, from: string, to: string) => void
  forget: (user: string, keys: readonly string[]) => void
}

export function toRecentEntry(item: ListItem, openedAt: number): RecentEntry {
  return {
    key: item.key,
    name: item.name,
    isDir: item.isDir,
    size: item.size,
    etag: item.etag,
    uploaded: item.uploaded,
    updated: item.updated,
    contentType: item.contentType,
    thumbnail: item.thumbnail,
    mtime: item.mtime,
    openedAt,
  }
}

export const useRecent = create<RecentState>()(
  persist(
    (set) => ({
      byUser: {},
      record: (user, item, at = Date.now()) =>
        set((state) => {
          const list = (state.byUser[user] ?? []).filter(
            (entry) => entry.key !== item.key
          )
          return {
            byUser: {
              ...state.byUser,
              [user]: [toRecentEntry(item, at), ...list].slice(0, RECENT_LIMIT),
            },
          }
        }),
      remove: (user, key) =>
        set((state) => ({
          byUser: {
            ...state.byUser,
            [user]: (state.byUser[user] ?? []).filter(
              (entry) => entry.key !== key
            ),
          },
        })),
      clear: (user) =>
        set((state) => ({ byUser: { ...state.byUser, [user]: [] } })),
      remap: (user, from, to) =>
        set((state) => ({
          byUser: {
            ...state.byUser,
            [user]: (state.byUser[user] ?? []).map((entry) => {
              const key = remapKey(entry.key, from, to)
              return key === entry.key
                ? entry
                : { ...entry, key, name: key.slice(key.lastIndexOf("/") + 1) }
            }),
          },
        })),
      forget: (user, keys) =>
        set((state) => ({
          byUser: {
            ...state.byUser,
            [user]: (state.byUser[user] ?? []).filter(
              (entry) =>
                !keys.some(
                  (key) => entry.key === key || entry.key.startsWith(`${key}/`)
                )
            ),
          },
        })),
    }),
    {
      name: "davflare.recent",
      version: 1,
      storage: createJSONStorage(() => safeStorage),
      partialize: ({ byUser }) => ({ byUser }),
    }
  )
)

const NO_RECENT: readonly RecentEntry[] = []

export function useRecentEntries(user: string): readonly RecentEntry[] {
  return useRecent((state) => state.byUser[user] ?? NO_RECENT)
}

/* ---------------------------------------------------------------------------------------------- */
/* Inspector (details panel).                                                                      */

interface InspectorState {
  open: boolean
  /** Item shown when nothing on screen drives the panel (opened from search, recent…). */
  item: ListItem | null
  /** A page renders the panel docked (desktop browser); otherwise the host shows a drawer. */
  docked: boolean
  setOpen: (open: boolean) => void
  show: (item: ListItem | null) => void
  setDocked: (docked: boolean) => void
}

export const useInspector = create<InspectorState>()(
  persist(
    (set) => ({
      open: false,
      item: null,
      docked: false,
      setOpen: (open) => set({ open }),
      show: (item) => set({ open: true, item }),
      setDocked: (docked) => set({ docked }),
    }),
    {
      name: "davflare.inspector",
      version: 1,
      storage: createJSONStorage(() => safeStorage),
      partialize: ({ open }) => ({ open }),
    }
  )
)

/* ---------------------------------------------------------------------------------------------- */
/* In-app clipboard (⌘C / ⌘X / ⌘V). The system clipboard carries the same keys; this copy dims    */
/* cut items and backs up browsers that drop custom clipboard types.                               */

interface ClipboardState {
  op: ClipboardOp | null
  keys: readonly string[]
  directories: readonly string[]
  set: (
    op: ClipboardOp,
    keys: readonly string[],
    directories: readonly string[]
  ) => void
  clear: () => void
}

export const useFileClipboard = create<ClipboardState>((set) => ({
  op: null,
  keys: [],
  directories: [],
  set: (op, keys, directories) => set({ op, keys, directories }),
  clear: () => set({ op: null, keys: [], directories: [] }),
}))

/* ---------------------------------------------------------------------------------------------- */
/* ⇧ held right now (so "Move to Trash" clicked with ⇧ deletes permanently, like Finder's ⌥).      */

let shiftHeld = false

if (typeof window !== "undefined") {
  const track = (event: KeyboardEvent | MouseEvent) => {
    shiftHeld = event.shiftKey
  }
  window.addEventListener("keydown", track, true)
  window.addEventListener("keyup", track, true)
  window.addEventListener("pointerdown", track, true)
  window.addEventListener("blur", () => {
    shiftHeld = false
  })
}

export function isShiftHeld(): boolean {
  return shiftHeld
}
