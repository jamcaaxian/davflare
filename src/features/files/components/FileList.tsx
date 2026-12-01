import * as React from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react"

import { useScrollContainer } from "@/components/scroll-container"
import { FileThumbnail } from "@/features/media"
import { getApiConfig } from "@/lib/api"
import { fileKind, isVisualMedia } from "@/lib/file-kind"
import { formatBytes, formatDateTime, formatRelativeTime } from "@/lib/format"
import { useLocale, useT, type MessageKey } from "@/lib/i18n"
import { usePrefs, type Density, type SortField } from "@/lib/prefs"
import { encodeKeyForUrl } from "@/lib/paths"
import { cn } from "@/lib/utils"

import { useDropTarget } from "../hooks/use-drop-target"
import { listLayout } from "../model/grid-nav"
import { useFolderCount } from "../hooks/use-folder-counts"
import { useItemInteraction } from "./browser-context"
import type { FileItemViewProps } from "./FileCard"
import { useScrollMargin, type FileViewProps } from "./FileGrid"
import { FileIcon, KIND_LABELS } from "./FileIcon"
import { ItemMenuButton, SelectCheck } from "./ItemControls"

const ROW_HEIGHT: Record<Density, number> = { comfortable: 48, compact: 38 }

const COLUMNS =
  "grid-cols-[minmax(0,1fr)_5.5rem_1.75rem] sm:grid-cols-[minmax(0,1fr)_6rem_10rem_1.75rem] lg:grid-cols-[minmax(0,1fr)_6.5rem_11rem_9rem_1.75rem]"

export function FileList({
  items,
  density,
  selection,
  focusKey,
  cut,
  selecting,
  navRef,
  "aria-label": label,
}: FileViewProps) {
  const scroller = useScrollContainer()
  const [element, setElement] = React.useState<HTMLDivElement | null>(null)
  const scrollMargin = useScrollMargin(element, scroller)
  const rowHeight = ROW_HEIGHT[density]

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scroller,
    estimateSize: () => rowHeight,
    overscan: 10,
    scrollMargin,
  })

  React.useEffect(() => {
    virtualizer.measure()
  }, [virtualizer, rowHeight])

  React.useEffect(() => {
    navRef.current = {
      layout: listLayout(items.map((item) => item.key)),
      scrollToKey: (key) => {
        const index = items.findIndex((item) => item.key === key)
        if (index >= 0) virtualizer.scrollToIndex(index, { align: "auto" })
      },
      pageRows: Math.max(
        1,
        Math.floor((scroller?.clientHeight ?? 600) / rowHeight)
      ),
    }
  }, [navRef, items, virtualizer, scroller, rowHeight])

  return (
    <div className="w-full">
      <ListHeader compact={density === "compact"} />
      <div
        ref={setElement}
        role="listbox"
        aria-multiselectable
        aria-label={label}
        className="relative w-full"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map((row) => {
          const item = items[row.index]
          return (
            <div
              key={item.key}
              role="presentation"
              className="absolute inset-x-0 top-0"
              style={{
                height: rowHeight,
                transform: `translateY(${row.start - scrollMargin}px)`,
              }}
            >
              <FileRow
                item={item}
                selected={selection.has(item.key)}
                focused={focusKey === item.key}
                cut={cut.has(item.key)}
                selecting={selecting}
                compact={density === "compact"}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ListHeader({ compact }: { compact: boolean }) {
  const t = useT()
  return (
    <div
      className={cn(
        "sticky top-0 z-10 -mx-2 mb-1 grid items-center gap-4 rounded-2xl bg-background/95 px-4 py-1.5 text-xs font-medium text-muted-foreground backdrop-blur-sm supports-backdrop-filter:bg-background/80",
        COLUMNS
      )}
    >
      <SortHeader
        field="name"
        label="common.name"
        className={compact ? "pl-9" : "pl-11"}
      />
      <SortHeader field="size" label="common.size" className="justify-end" />
      <SortHeader
        field="modified"
        label="common.modified"
        className="hidden sm:flex"
      />
      <SortHeader field="type" label="common.kind" className="hidden lg:flex" />
      <span className="sr-only">{t("files.sortBy")}</span>
    </div>
  )
}

function SortHeader({
  field,
  label,
  className,
}: {
  field: SortField
  label: MessageKey
  className?: string
}) {
  const t = useT()
  const sort = usePrefs((state) => state.sort)
  const order = usePrefs((state) => state.order)
  const setSort = usePrefs((state) => state.setSort)
  const active = sort === field
  const Arrow = order === "asc" ? ArrowUpIcon : ArrowDownIcon
  return (
    <button
      type="button"
      onClick={() => setSort(field)}
      aria-sort={
        active ? (order === "asc" ? "ascending" : "descending") : undefined
      }
      className={cn(
        "flex min-w-0 items-center gap-1 rounded-lg py-1 text-left transition-colors outline-none hover:text-foreground focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40",
        active && "text-foreground",
        className
      )}
    >
      <span className="truncate">{t(label)}</span>
      {active ? <Arrow className="size-3 shrink-0" /> : null}
    </button>
  )
}

const FileRow = React.memo(function FileRow({
  item,
  selected = false,
  focused = false,
  cut,
  selecting,
  compact,
}: FileItemViewProps & { compact: boolean }) {
  const media = !item.isDir && isVisualMedia(fileKind(item))
  const t = useT()
  const locale = useLocale()
  const interaction = useItemInteraction()
  const count = useFolderCount(item.key, item.isDir)
  const drop = useDropTarget(item.isDir ? item.key : "\u0000", {
    springLoad: true,
  })
  const dropHandlers = item.isDir ? drop.handlers : undefined
  const modified = item.mtime ?? item.uploaded

  return (
    <div
      role="option"
      aria-selected={selected}
      tabIndex={focused ? 0 : -1}
      data-key={item.key}
      data-selected={selected || undefined}
      draggable={interaction?.canDrag ?? false}
      onClick={(event) => interaction?.onClick(item, event)}
      onDoubleClick={(event) => interaction?.onDoubleClick(item, event)}
      onFocus={() => interaction?.onFocus(item)}
      onDragStart={(event) => interaction?.onDragStart(item, event)}
      onDragEnd={() => interaction?.onDragEnd()}
      onAuxClick={(event) => {
        if (event.button === 1 && item.isDir && getApiConfig().mode !== "embed")
          window.open(
            `/files/${encodeKeyForUrl(item.key)}`,
            "_blank",
            "noopener"
          )
      }}
      {...dropHandlers}
      className={cn(
        "group/item -mx-2 grid h-full w-[calc(100%+1rem)] cursor-default items-center gap-4 rounded-2xl px-4 text-left outline-none select-none [-webkit-touch-callout:none]",
        "transition-[background-color,opacity] duration-150 focus-visible:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring/30 hover-device:hover:bg-muted/60",
        selected && "bg-selection hover-device:hover:bg-selection",
        cut && "opacity-45",
        item.isDir && drop.active && "bg-brand-soft ring-2 ring-brand",
        COLUMNS
      )}
    >
      <span className="flex min-w-0 items-center gap-3">
        <span
          className={cn(
            "relative flex shrink-0 items-center justify-center",
            compact ? "size-6" : "size-8"
          )}
        >
          {media ? (
            // Photos and videos show themselves; the check rides on the corner.
            <span className="size-full overflow-hidden rounded-[0.5rem] bg-tile ring-1 ring-foreground/[0.06]">
              <FileThumbnail
                item={item}
                size="grid"
                className="size-full object-cover"
                fallback={<FileIcon item={item} variant="tile" />}
              />
            </span>
          ) : (
            <FileIcon
              item={item}
              variant="inline"
              className={cn(
                "transition-opacity",
                (selected || selecting) && "opacity-0",
                "group-hover/item:opacity-0"
              )}
            />
          )}
          <SelectCheck
            item={item}
            selected={selected}
            visible={selecting}
            className={
              media
                ? "absolute -top-1.5 -left-1.5 size-[1.125rem] [&_svg]:size-2.5"
                : "absolute size-5 [&_svg]:size-3"
            }
          />
        </span>
        <span className="min-w-0">
          <span
            className="block truncate text-sm font-medium"
            title={item.name}
          >
            {item.name}
          </span>
          <span className="block truncate numeric text-xs text-muted-foreground sm:hidden">
            {/* The size column already carries the folder's item count. */}
            {modified
              ? formatRelativeTime(modified, locale)
              : t("files.folder")}
          </span>
        </span>
      </span>
      <span className="text-right numeric text-[0.8125rem] text-muted-foreground">
        {item.isDir
          ? count === undefined
            ? "—"
            : t("files.itemCount", { count })
          : formatBytes(item.size, locale)}
      </span>
      <span
        className="hidden truncate numeric text-[0.8125rem] text-muted-foreground sm:block"
        title={formatDateTime(modified, locale)}
      >
        {modified ? formatRelativeTime(modified, locale) : "—"}
      </span>
      <span className="hidden truncate text-[0.8125rem] text-muted-foreground lg:block">
        {t(KIND_LABELS[fileKind(item)])}
      </span>
      <ItemMenuButton
        item={item}
        className="size-7 bg-transparent shadow-none max-md:opacity-100"
      />
    </div>
  )
})
