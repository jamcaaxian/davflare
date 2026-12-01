import * as React from "react"
import type { ListItem } from "@shared/api"

import type { MessageKey, Translate } from "@/lib/i18n"
import { createRegistry } from "@/lib/registry"

/**
 * File actions: everything you can do to files, declared once and rendered on every surface —
 * the context menu, the item overflow menu, the selection bar, the toolbar and the "New" menu.
 *
 * Owners register from `src/features/<feature>/register.ts`; surfaces render with
 * `<FileActionMenuItems>` (src/components/file-action-menu.tsx) or `useFileActions()`.
 */

/** Display order of groups; separators are drawn between groups. */
export const FILE_ACTION_GROUPS = [
  "create",
  "open",
  "share",
  "transfer",
  "organize",
  "publish",
  "info",
  "danger",
] as const

export type FileActionGroup = (typeof FILE_ACTION_GROUPS)[number]

/**
 * - `context`   right-click / long-press on items (and the ⋯ button on an item)
 * - `selection` the multi-select bar (one or more items selected)
 * - `toolbar`   page actions in the top bar for the current folder (no items)
 * - `create`    the "New" menu (upload, new folder, new text file…; no items)
 */
export type FileActionSurface = "context" | "selection" | "toolbar" | "create"

export interface FileActionContext {
  /** Folder the browser is showing ("" = root). */
  folder: string
  /** Items the action applies to: the selection or the right-clicked item. Empty for toolbar/create. */
  items: readonly ListItem[]
  surface: FileActionSurface
}

export interface FileAction {
  /** Globally unique, `<feature>.<verb>` (e.g. `shares.create`, `files.rename`). */
  id: string
  group: FileActionGroup
  /** i18n key, or a function for context-dependent labels ("Delete 3 items"). */
  label: MessageKey | ((ctx: FileActionContext, t: Translate) => string)
  icon?: React.ComponentType<{ className?: string }>
  /** Shown as a hint (`⌘⌫`, `F2`). Key handling itself belongs to the files feature. */
  shortcut?: string
  /** Sort order inside the group (ascending, default 100). */
  order?: number
  /** Where the action appears. Default: `["context", "selection"]`. */
  surfaces?: readonly FileActionSurface[]
  variant?: "default" | "destructive"
  /** Toolbar/selection surfaces render primary actions as buttons instead of menu items. */
  primary?: boolean
  /** Visibility predicate; default: always. */
  when?: (ctx: FileActionContext) => boolean
  run: (ctx: FileActionContext) => void | Promise<void>
}

const DEFAULT_SURFACES: readonly FileActionSurface[] = ["context", "selection"]

const registry = createRegistry<FileAction>()

export function registerFileAction(action: FileAction): () => void {
  return registry.register(action)
}

export function resolveFileActions(
  actions: readonly FileAction[],
  ctx: FileActionContext
): FileAction[] {
  return actions
    .filter((action) =>
      (action.surfaces ?? DEFAULT_SURFACES).includes(ctx.surface)
    )
    .filter((action) => {
      try {
        return action.when ? action.when(ctx) : true
      } catch {
        return false
      }
    })
    .sort((a, b) => {
      const group =
        FILE_ACTION_GROUPS.indexOf(a.group) -
        FILE_ACTION_GROUPS.indexOf(b.group)
      return group !== 0 ? group : (a.order ?? 100) - (b.order ?? 100)
    })
}

/** Actions visible for `ctx`, re-rendering when features register more. */
export function useFileActions(ctx: FileActionContext): FileAction[] {
  const all = registry.useAll()
  return React.useMemo(() => resolveFileActions(all, ctx), [all, ctx])
}

/** Same actions grouped (in display order) for menus with separators. */
export function groupFileActions(
  actions: readonly FileAction[]
): FileAction[][] {
  const groups: FileAction[][] = []
  let current: FileActionGroup | null = null
  for (const action of actions) {
    if (action.group !== current) {
      groups.push([])
      current = action.group
    }
    groups[groups.length - 1].push(action)
  }
  return groups
}

export function fileActionLabel(
  action: FileAction,
  ctx: FileActionContext,
  t: Translate
): string {
  return typeof action.label === "function"
    ? action.label(ctx, t)
    : t(action.label)
}

export function getRegisteredFileActions(): readonly FileAction[] {
  return registry.getAll()
}
