import * as React from "react"
import { useNavigate } from "@tanstack/react-router"
import { useVirtualizer } from "@tanstack/react-virtual"
import type { ListItem } from "@shared/api"
import { unquoteEtag } from "@shared/api/thumbs"
import { PlayIcon } from "lucide-react"

import { useScrollContainer } from "@/components/scroll-container"
import { FileIcon, FolderGlyph } from "@/features/files"
import { useElementSize } from "@/hooks/use-element-size"
import { cn } from "@/lib/utils"

import { useScrollMargin } from "../lib/hooks"
import { mediaKind } from "../lib/kinds"
import { justify, rowOffsets, type JustifiedRow } from "../lib/layout"
import { photoGap, pickThumbSize, targetRowHeight } from "../lib/sizing"
import { knownAspect, useAspectVersion } from "../lib/thumb-store"
import { FileThumbnail } from "./FileThumbnail"

export interface PhotoGridProps {
  /** Items in display order; non-visual files are rendered as compact tiles. */
  items: readonly ListItem[]
  /** Folder the items live in ("" = root). */
  folder: string
  /** Scroll container the grid virtualises against (defaults to the app scroller). */
  scrollElement: HTMLElement | null
  isSelected?: (key: string) => boolean
  /** Click on a tile (the browser applies its selection rules; plain clicks usually open). */
  onItemClick?: (item: ListItem, event: React.MouseEvent<HTMLElement>) => void
  onItemContextMenu?: (
    item: ListItem,
    event: React.MouseEvent<HTMLElement>
  ) => void
  /** Extra per-tile UI drawn by the browser (selection check, drag handle…). */
  renderOverlay?: (item: ListItem) => React.ReactNode
  /** Opens a file when no `onItemClick` is given. */
  onOpen?: (
    item: ListItem,
    origin: HTMLElement,
    items: readonly ListItem[]
  ) => void
  className?: string
}

/** Layout aspect ratio: the photo index, then what loaded thumbnails told us, then a guess. */
export function aspectOf(item: ListItem): number {
  if (item.media && item.media.w > 0 && item.media.h > 0)
    return item.media.w / item.media.h
  const learned = item.etag ? knownAspect(unquoteEtag(item.etag)) : undefined
  if (learned) return learned
  return mediaKind(item) ? 4 / 3 : 1
}

export function formatDuration(ms: number): string {
  const total = Math.round(ms / 1000)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = String(total % 60).padStart(2, "0")
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`
}

export interface PhotoTileProps {
  item: ListItem
  width: number
  height: number
  selected?: boolean
  onClick?: (event: React.MouseEvent<HTMLElement>) => void
  onContextMenu?: (event: React.MouseEvent<HTMLElement>) => void
  overlay?: React.ReactNode
  style?: React.CSSProperties
  className?: string
}

/** One justified tile: the picture fills it, chrome appears only where it carries meaning. */
export const PhotoTile = React.memo(function PhotoTile({
  item,
  width,
  height,
  selected = false,
  onClick,
  onContextMenu,
  overlay,
  style,
  className,
}: PhotoTileProps) {
  const kind = mediaKind(item)
  const isVideo = kind === "video"
  return (
    <button
      type="button"
      data-key={item.key}
      data-selected={selected || undefined}
      aria-label={item.name}
      aria-pressed={selected || undefined}
      onClick={onClick}
      onContextMenu={onContextMenu}
      style={{ width, height, ...style }}
      className={cn(
        "group/photo absolute overflow-hidden rounded-[10px] bg-tile text-left outline-none select-none",
        "transition-[transform,box-shadow] duration-200 ease-out-strong",
        "focus-visible:ring-3 focus-visible:ring-ring/40 active:scale-[0.985]",
        selected &&
          "ring-3 ring-selection-ring ring-offset-2 ring-offset-background",
        className
      )}
    >
      {item.isDir ? (
        <span className="flex size-full flex-col items-center justify-center gap-2 bg-card">
          <FolderGlyph className="w-1/3 max-w-16" />
          <span className="max-w-[85%] truncate text-xs font-medium">
            {item.name}
          </span>
        </span>
      ) : (
        <FileThumbnail
          item={item}
          size={pickThumbSize(Math.max(width, height))}
          fallback={<FileIcon item={item} variant="tile" />}
          className={cn(
            "transition-[filter,transform] duration-300 ease-out-strong",
            "hover-device:group-hover/photo:brightness-[1.04]",
            selected && "scale-[0.94] rounded-[8px]"
          )}
        />
      )}
      {!item.isDir && !kind ? (
        <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/45 to-transparent px-2.5 pt-6 pb-2 text-xs font-medium text-white">
          {item.name}
        </span>
      ) : null}
      {isVideo ? (
        <span className="absolute right-1.5 bottom-1.5 flex items-center gap-1 rounded-full bg-black/45 px-2 py-0.5 numeric text-[0.6875rem] font-medium text-white backdrop-blur-sm">
          <PlayIcon className="size-2.5 fill-current" />
          {item.media?.durationMs
            ? formatDuration(item.media.durationMs)
            : null}
        </span>
      ) : null}
      <span className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-black/5 ring-inset dark:ring-white/5" />
      {overlay}
    </button>
  )
})

/**
 * Justified, virtualised photo layout: rows keep every photo's aspect ratio and only rows near
 * the viewport are mounted, so thousands of photos scroll smoothly.
 */
export function PhotoGrid({
  items,
  folder,
  scrollElement,
  isSelected,
  onItemClick,
  onItemContextMenu,
  renderOverlay,
  onOpen,
  className,
}: PhotoGridProps) {
  const contextScroller = useScrollContainer()
  const scroller = scrollElement ?? contextScroller
  const navigate = useNavigate()
  const [sizeRef, { width }] = useElementSize<HTMLDivElement>()
  const [element, setElement] = React.useState<HTMLDivElement | null>(null)
  const ref = React.useCallback(
    (node: HTMLDivElement | null) => {
      sizeRef(node)
      setElement(node)
    },
    [sizeRef]
  )
  const aspectVersion = useAspectVersion()
  const gap = photoGap(width)
  const aspects = React.useMemo(
    () => items.map(aspectOf),
    // aspectVersion re-reads learned ratios after thumbnails load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, aspectVersion]
  )
  const rows = React.useMemo(
    () =>
      justify(aspects, { width, targetHeight: targetRowHeight(width), gap }),
    [aspects, width, gap]
  )
  const scrollMargin = useScrollMargin(element, scroller)
  const files = React.useMemo(
    () => items.filter((item) => !item.isDir),
    [items]
  )

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller,
    estimateSize: (index) => rows[index]!.height + gap,
    overscan: 3,
    scrollMargin,
  })
  React.useEffect(() => virtualizer.measure(), [rows, virtualizer])

  const handleClick = React.useCallback(
    (item: ListItem, event: React.MouseEvent<HTMLElement>) => {
      if (onItemClick) return onItemClick(item, event)
      if (item.isDir) {
        void navigate({ to: "/files/$", params: { _splat: item.key } })
        return
      }
      if (onOpen) onOpen(item, event.currentTarget, files)
    },
    [files, navigate, onItemClick, onOpen]
  )

  return (
    <div
      ref={ref}
      data-folder={folder}
      className={cn("relative w-full", className)}
      style={{ height: virtualizer.getTotalSize() }}
    >
      {virtualizer.getVirtualItems().map((virtualRow) => {
        const row: JustifiedRow = rows[virtualRow.index]!
        const offsets = rowOffsets(row, gap)
        return (
          <div
            key={virtualRow.key}
            className="absolute inset-x-0 top-0"
            style={{
              height: row.height,
              transform: `translateY(${virtualRow.start - scrollMargin}px)`,
            }}
          >
            {row.widths.map((tileWidth, i) => {
              const item = items[row.start + i]!
              return (
                <PhotoTile
                  key={item.key}
                  item={item}
                  width={tileWidth}
                  height={row.height}
                  style={{ left: offsets[i] }}
                  selected={isSelected?.(item.key) ?? false}
                  onClick={(event) => handleClick(item, event)}
                  onContextMenu={
                    onItemContextMenu
                      ? (event) => onItemContextMenu(item, event)
                      : undefined
                  }
                  overlay={renderOverlay?.(item)}
                />
              )
            })}
          </div>
        )
      })}
    </div>
  )
}
