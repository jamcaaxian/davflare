import * as React from "react"
import type { ListItem } from "@shared/api"

import { FileActionMenuItems } from "@/components/file-action-menu"
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu"
import {
  getRegisteredFileActions,
  resolveFileActions,
  type FileActionContext,
} from "@/lib/file-actions"

/**
 * One context menu for the whole browser: the item under the pointer (via `data-key`) gets the
 * `context` surface; empty space gets the folder's `create` surface (New folder, Upload…).
 * Opening is vetoed when nothing is registered for that target.
 * TODO(wave2:files): when the item is part of the selection, act on the whole selection.
 */
export function FileBrowserContextMenu({
  folder,
  items,
  children,
  className,
}: {
  folder: string
  items: readonly ListItem[]
  children: React.ReactNode
  className?: string
}) {
  const byKey = React.useMemo(() => new Map(items.map((item) => [item.key, item])), [items])
  const empty = React.useMemo<FileActionContext>(
    () => ({ folder, items: [], surface: "create" }),
    [folder]
  )
  const [ctx, setCtx] = React.useState<FileActionContext>(empty)
  const pending = React.useRef<FileActionContext>(empty)
  const [open, setOpen] = React.useState(false)

  function onContextMenuCapture(event: React.MouseEvent) {
    const element = (event.target as HTMLElement).closest<HTMLElement>("[data-key]")
    const item = element?.dataset.key ? byKey.get(element.dataset.key) : undefined
    const next: FileActionContext = item
      ? { folder, items: [item], surface: "context" }
      : empty
    pending.current = next
    setCtx(next)
  }

  return (
    <ContextMenu
      open={open}
      onOpenChange={(next) => {
        if (next && resolveFileActions(getRegisteredFileActions(), pending.current).length === 0) return
        setOpen(next)
      }}
    >
      <ContextMenuTrigger
        render={<div className={className} onContextMenuCapture={onContextMenuCapture} />}
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent className="w-60">
        <FileActionMenuItems ctx={ctx} kind="context" />
      </ContextMenuContent>
    </ContextMenu>
  )
}
