import * as React from "react"
import { motion, useReducedMotion } from "motion/react"
import { EllipsisIcon, FolderOpenIcon } from "lucide-react"
import type { ListItem } from "@shared/api"

import { FileActionMenuItems } from "@/components/file-action-menu"
import { Button } from "@/components/ui/button"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { FileThumbnail } from "@/features/media"
import type { FileActionContext } from "@/lib/file-actions"
import { useT } from "@/lib/i18n"
import { parentKey } from "@/lib/paths"
import { cn } from "@/lib/utils"

import { goToFolder } from "../model/navigation"
import { FileIcon, FolderGlyph } from "./FileIcon"

/**
 * A file or folder anywhere outside its folder (search results, Recent): thumbnail, name, where it
 * lives, the registered actions on right-click and ⋯, and "Show in folder".
 */
export const ItemRow = React.memo(function ItemRow({
  item,
  title,
  meta,
  onOpen,
  extra,
  index = 0,
}: {
  item: ListItem
  /** Defaults to the name. */
  title?: React.ReactNode
  /** Second line after the location. */
  meta?: string
  onOpen: (item: ListItem, origin: HTMLElement) => void
  /** More trailing buttons (shown on hover). */
  extra?: React.ReactNode
  /** Position in the list, for a short staggered entrance. */
  index?: number
}) {
  const t = useT()
  const reduceMotion = useReducedMotion()
  const parent = parentKey(item.key)
  const ctx = React.useMemo<FileActionContext>(
    () => ({ folder: parent, items: [item], surface: "context" }),
    [parent, item]
  )
  const reveal =
    "opacity-0 transition-opacity group-hover/row:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100"

  return (
    <motion.li
      initial={reduceMotion || index > 12 ? false : { opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: 0.2,
        delay: Math.min(index, 12) * 0.014,
        ease: [0.23, 1, 0.32, 1],
      }}
      className="group/row relative"
    >
      <ContextMenu>
        <ContextMenuTrigger
          render={
            <button
              type="button"
              data-key={item.key}
              onClick={(event) => onOpen(item, event.currentTarget)}
              className={cn(
                "flex w-full items-center gap-3.5 rounded-[1.25rem] py-2 pr-24 pl-2 text-left outline-none select-none [-webkit-touch-callout:none]",
                "transition-[background-color,transform] duration-150 ease-out-strong active:scale-[0.995] hover-device:hover:bg-background",
                "focus-visible:bg-background focus-visible:ring-2 focus-visible:ring-ring/30 max-md:pr-14"
              )}
            />
          }
        >
          <span className="relative size-11 shrink-0 overflow-hidden rounded-xl bg-tile shadow-card ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.08]">
            {item.isDir ? (
              <span className="flex size-full items-center justify-center bg-card">
                <FolderGlyph className="w-7" />
              </span>
            ) : (
              <FileThumbnail
                item={item}
                size="grid"
                className="size-full object-cover"
                fallback={<FileIcon item={item} variant="tile" />}
              />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">
              {title ?? item.name}
            </span>
            <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              <FolderGlyph className="w-3.5 shrink-0 opacity-80" />
              <span className="truncate">
                {parent ? `/${parent}` : t("files.root")}
              </span>
              {meta ? (
                <>
                  <span aria-hidden className="text-muted-foreground/50">
                    ·
                  </span>
                  <span className="shrink-0 numeric">{meta}</span>
                </>
              ) : null}
            </span>
          </span>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-60">
          <FileActionMenuItems ctx={ctx} kind="context" />
        </ContextMenuContent>
      </ContextMenu>
      <div className="absolute top-1/2 right-2.5 flex -translate-y-1/2 items-center gap-0.5">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("files.showInFolder")}
          title={t("files.showInFolder")}
          onClick={() => goToFolder({ folder: parent, reveal: item.key })}
          className={cn("text-muted-foreground max-md:opacity-100", reveal)}
        >
          <FolderOpenIcon />
        </Button>
        {extra}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("files.itemActions")}
                className={cn("text-muted-foreground max-md:hidden", reveal)}
              />
            }
          >
            <EllipsisIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <FileActionMenuItems ctx={ctx} kind="dropdown" />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </motion.li>
  )
})

/** Wraps rows in the Luma grouped surface. */
export function ItemRowGroup({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <ul
      className={cn(
        "rounded-[1.75rem] bg-surface p-1.5 ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.08]",
        className
      )}
    >
      {children}
    </ul>
  )
}
