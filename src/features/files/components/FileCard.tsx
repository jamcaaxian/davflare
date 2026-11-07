import * as React from "react"
import { Link } from "@tanstack/react-router"
import type { ListItem } from "@shared/api"

import { FileThumbnail } from "@/features/media"
import { formatBytes, formatRelativeTime } from "@/lib/format"
import { useLocale, useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { FileIcon, FolderGlyph } from "./FileIcon"

export interface FileItemViewProps {
  item: ListItem
  /** Opens the item (navigate / preview); folders render real links instead. */
  onOpen: (item: ListItem, origin: HTMLElement | null) => void
  /** TODO(wave2:files): selection state + check badge. */
  selected?: boolean
  /** Extra props for the interactive element (selection handlers, drag, aria). */
  interactionProps?: React.HTMLAttributes<HTMLElement>
}

/** Meta line: "Folder" or "2.4 MB · 3 days ago". */
export function useItemMeta(item: ListItem): string {
  const t = useT()
  const locale = useLocale()
  if (item.isDir) return t("files.folder")
  const parts = [formatBytes(item.size, locale), formatRelativeTime(item.mtime ?? item.uploaded, locale)]
  return parts.filter(Boolean).join(" · ")
}

/**
 * Grid cell: the preview fills a soft square tile; name and meta sit underneath.
 * Folders are links (middle-click / ⌘-click open a new tab), files are buttons.
 */
export const FileCard = React.memo(function FileCard({
  item,
  onOpen,
  selected = false,
  interactionProps,
}: FileItemViewProps) {
  const meta = useItemMeta(item)

  const body = (
    <>
      <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-tile shadow-card ring-1 ring-foreground/[0.04] transition-shadow duration-200 ease-out-strong group-hover/card:shadow-card-hover dark:ring-foreground/[0.06]">
        <FileThumbnail
          item={item}
          size="grid"
          className="size-full object-cover"
          fallback={<FileIcon item={item} variant="tile" />}
        />
      </div>
      <div className="min-w-0 px-1 pb-0.5">
        <p className="truncate text-[0.8125rem] leading-5 font-medium" title={item.name}>
          {item.name}
        </p>
        <p className="numeric truncate text-xs leading-4 text-muted-foreground">{meta}</p>
      </div>
    </>
  )

  const className = cn(
    "group/card flex w-full flex-col gap-2.5 rounded-[1.375rem] p-1.5 text-left outline-none select-none",
    "transition-[background-color,box-shadow,transform] duration-150 ease-out-strong",
    "hover-device:hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/30",
    "active:scale-[0.985]",
    selected && "bg-selection ring-2 ring-selection-ring hover-device:hover:bg-selection"
  )

  if (item.isDir) {
    return (
      <Link
        to="/files/$"
        params={{ _splat: item.key }}
        className={className}
        data-key={item.key}
        data-selected={selected || undefined}
        draggable={false}
        {...interactionProps}
      >
        {body}
      </Link>
    )
  }

  return (
    <button
      type="button"
      className={className}
      data-key={item.key}
      data-selected={selected || undefined}
      onClick={(event) => onOpen(item, event.currentTarget)}
      {...interactionProps}
    >
      {body}
    </button>
  )
})

/**
 * Folder chip for the grid's folder section: compact, name-first, lifted card.
 * Always a link (middle-click / ⌘-click open a new tab).
 */
export const FolderCard = React.memo(function FolderCard({
  item,
  selected = false,
  interactionProps,
}: FileItemViewProps) {
  const locale = useLocale()
  const modified = item.mtime ?? item.uploaded
  return (
    <Link
      to="/files/$"
      params={{ _splat: item.key }}
      data-key={item.key}
      data-selected={selected || undefined}
      draggable={false}
      className={cn(
        "group/folder flex h-14 w-full items-center gap-3 rounded-2xl bg-card px-3.5 text-left outline-none select-none",
        "shadow-card ring-1 ring-foreground/[0.05] transition-[box-shadow,background-color,transform] duration-150 ease-out-strong dark:ring-foreground/[0.08]",
        "hover-device:hover:shadow-card-hover focus-visible:ring-3 focus-visible:ring-ring/30 active:scale-[0.99]",
        selected && "bg-selection ring-2 ring-selection-ring"
      )}
      {...interactionProps}
    >
      <FolderGlyph className="w-8 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[0.8125rem] leading-5 font-medium" title={item.name}>
          {item.name}
        </span>
        {modified ? (
          <span className="numeric block truncate text-xs leading-4 text-muted-foreground">
            {formatRelativeTime(modified, locale)}
          </span>
        ) : null}
      </span>
    </Link>
  )
})
