import type * as React from "react"
import { create } from "zustand"

import type { MessageKey, Translate } from "@/lib/i18n"
import { createRegistry } from "@/lib/registry"

/**
 * ⌘K command palette registry. Static commands are registered at load; providers return
 * results for the current query (e.g. file search) and are queried as the user types.
 */

export interface CommandContext {
  /** Router navigation (string paths only, e.g. `/files/Photos`). */
  navigate: (to: string) => void
  /** Closes the palette (commands that open dialogs call this first). */
  close: () => void
  t: Translate
}

export interface CommandGroup {
  id: string
  label: MessageKey
  /** Ascending; built-ins: navigation 10, actions 20, theme 80, language 90. */
  order: number
}

export interface Command {
  id: string
  /** `CommandGroup.id` */
  group: string
  label: MessageKey | ((t: Translate) => string)
  icon?: React.ComponentType<{ className?: string }>
  /** Extra search terms (both languages help: "upload 上传"). */
  keywords?: readonly string[]
  /** Display hint, e.g. "G F". */
  shortcut?: string
  when?: () => boolean
  run: (ctx: CommandContext) => void | Promise<void>
}

export interface CommandResult {
  id: string
  label: string
  /** Rich rendering of `label` (e.g. highlighted matches). Must render user text as text nodes. */
  labelContent?: React.ReactNode
  description?: string
  icon?: React.ComponentType<{ className?: string }>
  run: (ctx: CommandContext) => void | Promise<void>
}

export interface CommandProvider {
  id: string
  group: string
  /** Minimum query length before `search` runs (default 2). */
  minQuery?: number
  search: (
    query: string,
    options: { signal: AbortSignal }
  ) => Promise<CommandResult[]>
}

const groups = createRegistry<CommandGroup>()
const commands = createRegistry<Command>()
const providers = createRegistry<CommandProvider>()

export const registerCommandGroup = (group: CommandGroup) =>
  groups.register(group)
export const registerCommand = (command: Command) => commands.register(command)
export const registerCommandProvider = (provider: CommandProvider) =>
  providers.register(provider)

export const useCommandGroups = () => groups.useAll()
export const useCommands = () => commands.useAll()
export const useCommandProviders = () => providers.useAll()

export function commandLabel(command: Command, t: Translate): string {
  return typeof command.label === "function"
    ? command.label(t)
    : t(command.label)
}

/* ---------------------------------------------------------------------------------------------- */
/* Palette visibility (opened by ⌘K, "/", the search button, or programmatically).                */

interface CommandPaletteState {
  open: boolean
  setOpen: (open: boolean) => void
  toggle: () => void
}

export const useCommandPalette = create<CommandPaletteState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  toggle: () => set((state) => ({ open: !state.open })),
}))

export function openCommandPalette() {
  useCommandPalette.getState().setOpen(true)
}
