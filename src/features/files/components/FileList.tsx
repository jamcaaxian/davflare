import * as React from "react"
import { Link } from "@tanstack/react-router"
import { useVirtualizer } from "@tanstack/react-virtual"
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react"
import type { ListItem } from "@shared/api"

import { useScrollContainer } from "@/components/scroll-container"
import { fileKind } from "@/lib/file-kind"
import { formatBytes, formatDateTime, formatRelativeTime } from "@/lib/format"
import { useLocale, useT, type MessageKey } from "@/lib/i18n"
import { usePrefs, type Density, type SortField } from "@/lib/prefs"
import { cn } from "@/lib/utils"

import type { FileItemViewProps } from "./FileCard"
import { FileIcon, KIND_LABELS } from "./FileIcon"

const ROW_HEIGHT: Record<Density, number> = { comfortable: 48, compact: 38 }

const COLUMNS =
  "grid-cols-[minmax(0,1fr)_5.5rem] sm:grid-cols-[minmax(0,1fr)_6rem_10rem] lg:grid-cols-[minmax(0,1fr)_6.5rem_11rem_9rem]"

export interface FileListProps extends Pick<FileItemViewProps, "onOpen"> {
  items: readonly ListItem[]
  density: Density
  isSelected?: (item: ListItem) => boolean
  itemProps?: (item: ListItem) => React.HTMLAttributes<HTMLElement> | undefined
}

export function FileList({ items, density, onOpen, isSelected, itemProps }: FileListProps) {
  const scroller = useScrollContainer()
  const [element, setElement] = React.useState<HTMLDivElement | null>(null)
  const [scrollMargin, setScrollMargin] = React.useState(0)
  const rowHeight = ROW_HEIGHT[density]

  React.useLayoutEffect(() => {
    if (!element || !scroller) return
    const measure = () => {
      const next = Math.round(
        element.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
      )
      setScrollMargin((previous) => (previous === next ? previous : next))
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [element, scroller])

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

  return (
    <div className="w-full">
      <ListHeader />
      <div
        ref={setElement}
        role="list"
        className="relative w-full"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map((row) => {
          const item = items[row.index]
          return (
            <div
              key={item.key}
              role="listitem"
              className="absolute inset-x-0 top-0"
              style={{ height: rowHeight, transform: `translateY(${row.start - scrollMargin}px)` }}
            >
              <FileRow
                item={item}
                onOpen={onOpen}
                selected={isSelected?.(item)}
                interactionProps={itemProps?.(item)}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ListHeader() {
  const t = useT()
  return (
    <div
      className={cn(
        "sticky top-0 z-10 -mx-2 mb-1 grid items-center gap-4 rounded-2xl bg-background/95 px-4 py-1.5 text-xs font-medium text-muted-foreground backdrop-blur-sm supports-backdrop-filter:bg-background/80",
        COLUMNS
      )}
    >
      <SortHeader field="name" label="common.name" />
      <SortHeader field="size" label="common.size" className="justify-end" />
      <SortHeader field="modified" label="common.modified" className="hidden sm:flex" />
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
      aria-sort={active ? (order === "asc" ? "ascending" : "descending") : undefined}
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
  onOpen,
  selected = false,
  interactionProps,
}: FileItemViewProps) {
  const t = useT()
  const locale = useLocale()
  const modified = item.mtime ?? item.uploaded

  const content = (
    <>
      <span className="flex min-w-0 items-center gap-3">
        <FileIcon item={item} variant="inline" />
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium" title={item.name}>
            {item.name}
          </span>
          <span className="numeric block truncate text-xs text-muted-foreground sm:hidden">
            {item.isDir ? t("files.folder") : formatRelativeTime(modified, locale)}
          </span>
        </span>
      </span>
      <span className="numeric text-right text-[0.8125rem] text-muted-foreground">
        {item.isDir ? "—" : formatBytes(item.size, locale)}
      </span>
      <span
        className="numeric hidden truncate text-[0.8125rem] text-muted-foreground sm:block"
        title={formatDateTime(modified, locale)}
      >
        {modified ? formatRelativeTime(modified, locale) : "—"}
      </span>
      <span className="hidden truncate text-[0.8125rem] text-muted-foreground lg:block">
        {t(KIND_LABELS[fileKind(item)])}
      </span>
    </>
  )

  const className = cn(
    "-mx-2 grid h-full w-[calc(100%+1rem)] items-center gap-4 rounded-2xl px-4 text-left outline-none select-none",
    "transition-colors duration-150 hover-device:hover:bg-muted/60 focus-visible:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring/30",
    selected && "bg-selection hover-device:hover:bg-selection",
    COLUMNS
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
        {content}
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
      {content}
    </button>
  )
})
