import * as React from "react"
import type { ListItem } from "@shared/api"

import { FileThumbnail } from "@/features/media"
import { getApiConfig } from "@/lib/api"
import { formatBytes, formatRelativeTime } from "@/lib/format"
import { useLocale, useT } from "@/lib/i18n"
import { encodeKeyForUrl } from "@/lib/paths"
import { cn } from "@/lib/utils"

import { useDropTarget } from "../hooks/use-drop-target"
import { useFolderCount } from "../hooks/use-folder-counts"
import { useItemInteraction, type ItemFlags } from "./browser-context"
import { FileIcon, FolderGlyph } from "./FileIcon"
import { ItemMenuButton, SelectCheck } from "./ItemControls"

export interface FileItemViewProps extends ItemFlags {
  item: ListItem
}

/** Meta line: "12 items" for folders, "2.4 MB · 3 days ago" for files. */
export function useItemMeta(item: ListItem): string {
  const t = useT()
  const locale = useLocale()
  const count = useFolderCount(item.key, item.isDir)
  if (item.isDir) {
    if (count === undefined) return t("files.folder")
    return count === 0
      ? t("files.emptyFolder")
      : t("files.itemCount", { count })
  }
  return [
    formatBytes(item.size, locale),
    formatRelativeTime(item.mtime ?? item.uploaded, locale),
  ]
    .filter(Boolean)
    .join(" · ")
}

/** Shared option semantics: roving tabindex, selection state, pointer + drag wiring. */
function useOptionProps(
  item: ListItem,
  { selected = false, focused = false }: ItemFlags
) {
  const interaction = useItemInteraction()
  return {
    role: "option" as const,
    "aria-selected": selected,
    tabIndex: focused ? 0 : -1,
    "data-key": item.key,
    "data-selected": selected || undefined,
    draggable: interaction?.canDrag ?? false,
    onClick: (event: React.MouseEvent<HTMLElement>) =>
      interaction?.onClick(item, event),
    onDoubleClick: (event: React.MouseEvent<HTMLElement>) =>
      interaction?.onDoubleClick(item, event),
    onFocus: () => interaction?.onFocus(item),
    onDragStart: (event: React.DragEvent<HTMLElement>) =>
      interaction?.onDragStart(item, event),
    onDragEnd: () => interaction?.onDragEnd(),
    // Middle-click opens folders in a new tab, as links would.
    onAuxClick: (event: React.MouseEvent<HTMLElement>) => {
      if (event.button === 1 && item.isDir && getApiConfig().mode !== "embed")
        window.open(`/files/${encodeKeyForUrl(item.key)}`, "_blank", "noopener")
    },
  }
}

/** Grid tile: the preview fills a soft square; name and meta sit underneath. */
export const FileCard = React.memo(function FileCard({
  item,
  selected = false,
  focused = false,
  cut,
  selecting,
}: FileItemViewProps) {
  const meta = useItemMeta(item)
  const option = useOptionProps(item, { selected, focused })

  return (
    <div
      {...option}
      className={cn(
        "group/item relative flex w-full cursor-default flex-col gap-2.5 rounded-[1.375rem] p-1.5 text-left outline-none select-none [-webkit-touch-callout:none]",
        "transition-[background-color,box-shadow,opacity,transform] duration-150 ease-out-strong",
        "focus-visible:ring-3 focus-visible:ring-ring/30 hover-device:hover:bg-muted/60",
        "active:scale-[0.985]",
        selected && "bg-selection hover-device:hover:bg-selection",
        cut && "opacity-45"
      )}
    >
      <div
        className={cn(
          "relative aspect-square w-full overflow-hidden rounded-2xl bg-tile shadow-card ring-1 ring-foreground/[0.04] transition-shadow duration-200 ease-out-strong group-hover/item:shadow-card-hover dark:ring-foreground/[0.06]",
          selected && "ring-2 ring-selection-ring"
        )}
      >
        <FileThumbnail
          item={item}
          size="grid"
          className="size-full object-cover"
          fallback={<FileIcon item={item} variant="tile" />}
        />
        <SelectCheck
          item={item}
          selected={selected}
          visible={selecting}
          className="absolute top-2 left-2"
        />
        <ItemMenuButton
          item={item}
          className="absolute top-2 right-2 max-md:hidden"
        />
      </div>
      <div className="min-w-0 px-1 pb-0.5">
        <p
          className="truncate text-[0.8125rem] leading-5 font-medium"
          title={item.name}
        >
          {item.name}
        </p>
        <p className="truncate numeric text-xs leading-4 text-muted-foreground">
          {meta}
        </p>
      </div>
    </div>
  )
})

/** Folder chip: compact, name-first, lifted card; a drop target that springs open on hover. */
export const FolderCard = React.memo(function FolderCard({
  item,
  selected = false,
  focused = false,
  cut,
  selecting,
}: FileItemViewProps) {
  const meta = useItemMeta(item)
  const option = useOptionProps(item, { selected, focused })
  const drop = useDropTarget(item.key, { springLoad: true })

  return (
    <div
      {...option}
      {...drop.handlers}
      data-drop-active={drop.active || undefined}
      className={cn(
        "group/item relative flex h-14 w-full cursor-default items-center gap-3 rounded-2xl bg-card px-3.5 text-left outline-none select-none [-webkit-touch-callout:none]",
        "shadow-card ring-1 ring-foreground/[0.05] transition-[box-shadow,background-color,transform,opacity] duration-150 ease-out-strong dark:ring-foreground/[0.08]",
        "focus-visible:ring-3 focus-visible:ring-ring/30 active:scale-[0.99] hover-device:hover:shadow-card-hover",
        selected && "bg-selection ring-2 ring-selection-ring",
        cut && "opacity-45",
        drop.active &&
          "scale-[1.02] bg-brand-soft shadow-card-hover ring-2 ring-brand"
      )}
    >
      <span className="relative shrink-0">
        <FolderGlyph
          className={cn(
            "w-8 transition-transform duration-200 ease-out-strong",
            drop.active && "scale-110 -rotate-6"
          )}
        />
        <SelectCheck
          item={item}
          selected={selected}
          visible={selecting}
          className="absolute -top-1.5 -left-1.5 size-[1.125rem] [&_svg]:size-3"
        />
      </span>
      <span className="min-w-0 flex-1">
        <span
          className="block truncate text-[0.8125rem] leading-5 font-medium"
          title={item.name}
        >
          {item.name}
        </span>
        <span className="block truncate numeric text-xs leading-4 text-muted-foreground">
          {meta}
        </span>
      </span>
      <ItemMenuButton
        item={item}
        className="-mr-1.5 shrink-0 bg-transparent shadow-none max-md:hidden"
      />
    </div>
  )
})
