import * as React from "react"
import type { ListItem } from "@shared/api"

import { FileActionMenuItems } from "@/components/file-action-menu"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import {
  getRegisteredFileActions,
  resolveFileActions,
  type FileActionContext,
} from "@/lib/file-actions"

import type { ItemInteraction } from "./browser-context"

/**
 * One context menu for the whole browser. On an item it acts on the selection when the item is
 * part of it (otherwise the item becomes the selection, like Finder); on empty space it offers the
 * folder's `create` actions. Touch long-presses open the action sheet instead (useLongPress).
 */
export function FileBrowserContextMenu({
  folder,
  byKey,
  interaction,
  pointerType,
  onEmptySpace,
  children,
  className,
}: {
  folder: string
  byKey: ReadonlyMap<string, ListItem>
  interaction: ItemInteraction
  pointerType: React.RefObject<string>
  /** Right-click on empty space (clears the selection, like Finder). */
  onEmptySpace?: () => void
  children: React.ReactNode
  className?: string
}) {
  const empty = React.useMemo<FileActionContext>(
    () => ({ folder, items: [], surface: "create" }),
    [folder]
  )
  const [ctx, setCtx] = React.useState<FileActionContext>(empty)
  const pending = React.useRef<FileActionContext>(empty)
  const [open, setOpen] = React.useState(false)

  function target(event: React.SyntheticEvent): FileActionContext {
    const element = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-key]"
    )
    const item = element?.dataset.key
      ? byKey.get(element.dataset.key)
      : undefined
    if (!item) {
      onEmptySpace?.()
      return empty
    }
    const next = interaction.menuContext(item)
    interaction.prepareMenu(item)
    return next
  }

  return (
    <ContextMenu
      open={open}
      onOpenChange={(next) => {
        if (next && pointerType.current === "touch") return
        if (
          next &&
          resolveFileActions(getRegisteredFileActions(), pending.current)
            .length === 0
        )
          return
        setOpen(next)
      }}
    >
      <ContextMenuTrigger
        render={
          <div
            className={className}
            onContextMenuCapture={(event) => {
              if (pointerType.current === "touch") return
              const next = target(event)
              pending.current = next
              setCtx(next)
            }}
          />
        }
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent className="w-60">
        <FileActionMenuItems ctx={ctx} kind="context" />
      </ContextMenuContent>
    </ContextMenu>
  )
}
