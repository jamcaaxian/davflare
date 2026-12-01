import * as React from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
import type { ListItem } from "@shared/api"
import { parentKey } from "@shared/paths"
import { CheckIcon } from "lucide-react"

import { FileActionMenuItems } from "@/components/file-action-menu"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import { useElementSize } from "@/hooks/use-element-size"
import type { FileActionContext } from "@/lib/file-actions"
import { formatNumber } from "@/lib/format"
import { useLocale, useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { aspectOf, PhotoTile } from "../components/PhotoGrid"
import { useMediaQuery, useScrollMargin } from "../lib/hooks"
import { photoGap, targetRowHeight } from "../lib/sizing"
import { useAspectVersion } from "../lib/thumb-store"
import { openPreview } from "../index"
import { dayLabel, monthLabel } from "./labels"
import { Scrubber } from "./Scrubber"
import {
  buildTimeline,
  itemDate,
  lastAtOrAbove,
  timelineMetrics,
  type TimelineLayout,
  type TimelineRow,
} from "./timeline-layout"

type DayRow = Extract<TimelineRow, { kind: "day" }>
type PhotoRowData = Extract<TimelineRow, { kind: "photos" }>

/** Cheap fingerprint of every item's layout aspect ratio. */
function aspectHash(items: readonly ListItem[]): number {
  let hash = 2166136261
  for (const item of items)
    hash = Math.imul(hash ^ Math.round(aspectOf(item) * 1000), 16777619)
  return hash
}

export interface TimelineProps {
  items: readonly ListItem[]
  scroller: HTMLElement
  selected: ReadonlySet<string>
  /** Selection mode (phones): taps select instead of opening. */
  selecting: boolean
  onSelectedChange: (next: ReadonlySet<string>) => void
  /** Display order, for "select all" and ranges. */
  onLayout?: (items: readonly ListItem[]) => void
}

/** Round check on a tile or day heading (a span inside tiles: they are buttons already). */
function SelectCheck({
  checked,
  visible,
  onToggle,
  label,
  className,
}: {
  checked: boolean
  visible: boolean
  onToggle: () => void
  label?: string
  className?: string
}) {
  return (
    <span
      role={label ? "checkbox" : undefined}
      aria-checked={label ? checked : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      tabIndex={label ? 0 : undefined}
      data-checked={checked || undefined}
      data-visible={visible || undefined}
      onClick={(event) => {
        event.stopPropagation()
        onToggle()
      }}
      onKeyDown={(event) => {
        if (event.key === " " || event.key === "Enter") {
          event.preventDefault()
          onToggle()
        }
      }}
      className={cn(
        "flex size-[1.375rem] shrink-0 cursor-pointer items-center justify-center rounded-full text-transparent outline-none",
        "bg-background/70 shadow-[0_1px_3px_oklch(0_0_0/0.25)] ring-[1.5px] ring-foreground/25 backdrop-blur-sm",
        "opacity-0 transition-[opacity,background-color,transform] duration-150 ease-out-strong active:scale-90",
        "focus-visible:opacity-100 focus-visible:ring-ring data-visible:opacity-100",
        "data-checked:bg-brand data-checked:text-brand-foreground data-checked:opacity-100 data-checked:ring-brand",
        className
      )}
    >
      <CheckIcon className="size-3.5" strokeWidth={3} />
    </span>
  )
}

interface RowProps {
  items: readonly ListItem[]
  selected: ReadonlySet<string>
  /** Checks always visible (selection mode or a selection exists). */
  selecting: boolean
  onTileClick: (item: ListItem, event: React.MouseEvent<HTMLElement>) => void
  onToggle: (item: ListItem) => void
  onToggleDay: (row: DayRow) => void
}

const DayHeading = React.memo(function DayHeading({
  row,
  items,
  selected,
  selecting,
  onToggleDay,
}: Pick<RowProps, "items" | "selected" | "selecting" | "onToggleDay"> & {
  row: DayRow
}) {
  const t = useT()
  const locale = useLocale()
  const count = row.end - row.start
  let all = count > 0
  for (let i = row.start; i < row.end && all; i++)
    all = selected.has(items[i]!.key)
  return (
    <div className="group/day flex w-full items-center">
      {/* The check slides in on hover (or while selecting), nudging the date like Google Photos. */}
      <span
        className={cn(
          "-my-1 flex shrink-0 overflow-hidden py-1 transition-[width] duration-200 ease-out-strong",
          selecting || all
            ? "w-8"
            : "w-0 group-focus-within/day:w-8 hover-device:group-hover/day:w-8"
        )}
      >
        <SelectCheck
          checked={all}
          visible
          onToggle={() => onToggleDay(row)}
          label={all ? t("media.deselectDay") : t("media.selectDay")}
          className="ml-px"
        />
      </span>
      <h3 className="truncate text-[0.9375rem] font-semibold tracking-tight">
        {dayLabel(row.date, locale, {
          today: t("media.today"),
          yesterday: t("media.yesterday"),
        })}
      </h3>
      <span className="ml-2.5 shrink-0 numeric text-xs text-muted-foreground">
        {t("media.dayCount", { count: formatNumber(count, locale) })}
      </span>
    </div>
  )
})

/** One justified row; memoised so scrolling only renders the rows that come into view. */
const PhotoRow = React.memo(function PhotoRow({
  row,
  items,
  selected,
  selecting,
  onTileClick,
  onToggle,
}: Omit<RowProps, "onToggleDay"> & { row: PhotoRowData }) {
  return row.widths.map((tileWidth, i) => {
    const item = items[row.start + i]!
    const isSelected = selected.has(item.key)
    return (
      <PhotoTile
        key={item.key}
        item={item}
        width={tileWidth}
        height={row.photoHeight}
        style={{ left: row.offsets[i] }}
        selected={isSelected}
        onClick={(event) => onTileClick(item, event)}
        overlay={
          <SelectCheck
            checked={isSelected}
            visible={selecting}
            onToggle={() => onToggle(item)}
            className="absolute top-2 left-2 ring-white/90 group-hover/photo:opacity-100"
          />
        }
      />
    )
  })
})

/** A handler with a stable identity that always calls the latest version (memoised rows stay put). */
function useStableHandler<A extends unknown[]>(
  handler: (...args: A) => void
): (...args: A) => void {
  const latest = React.useRef(handler)
  React.useLayoutEffect(() => {
    latest.current = handler
  })
  return React.useCallback((...args: A) => latest.current(...args), [])
}

/**
 * The date that the top of the viewport is in, pinned under the top bar; the next heading pushes
 * it out of the way, like section headers in a native list.
 */
function PinnedDay({
  layout,
  scroller,
  scrollMargin,
  dayHeight,
  render,
}: {
  layout: TimelineLayout<ListItem>
  scroller: HTMLElement
  scrollMargin: number
  dayHeight: number
  render: (row: DayRow) => React.ReactNode
}) {
  const [index, setIndex] = React.useState(-1)
  const barRef = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    // Top of the first heading after each day heading (a later day or the next month).
    const nextTop: number[] = []
    let dayIndex = -1
    for (const row of layout.rows) {
      if (row.kind === "photos") continue
      if (dayIndex >= 0 && nextTop[dayIndex] === undefined)
        nextTop[dayIndex] = row.top
      if (row.kind === "day") dayIndex++
    }
    const update = () => {
      const y = scroller.scrollTop - scrollMargin
      const i = lastAtOrAbove(layout.days, y)
      setIndex(i >= 0 && y > layout.days[i]!.top ? i : -1)
      const bar = barRef.current
      if (bar && i >= 0) {
        const distance = (nextTop[i] ?? Infinity) - y
        bar.style.transform =
          distance < dayHeight ? `translateY(${distance - dayHeight}px)` : ""
      }
    }
    update()
    scroller.addEventListener("scroll", update, { passive: true })
    return () => scroller.removeEventListener("scroll", update)
  }, [layout, scroller, scrollMargin, dayHeight])

  const row = index >= 0 ? layout.days[index] : undefined
  return (
    <div className="pointer-events-none sticky top-0 z-20 h-0">
      <div
        ref={barRef}
        className={cn(
          "absolute inset-x-0 top-0 -mx-4 flex items-center bg-background/90 px-4 shadow-[0_1px_0_var(--border)] backdrop-blur-xl sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10",
          row ? "pointer-events-auto opacity-100" : "opacity-0"
        )}
        style={{ height: dayHeight }}
      >
        {row ? render(row) : null}
      </div>
    </div>
  )
}

/**
 * Photos and videos by month and day: justified rows per day, virtualised (thousands of items
 * scroll smoothly), the current day pinned, a month rail for jumping, selection and the file
 * actions from the registry.
 */
export function Timeline({
  items,
  scroller,
  selected,
  selecting,
  onSelectedChange,
  onLayout,
}: TimelineProps) {
  const t = useT()
  const locale = useLocale()
  const pointerFine = useMediaQuery("(hover: hover) and (pointer: fine)")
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
  const metrics = timelineMetrics(width)
  // Thumbnails report their aspect ratio as they load; only a real change re-lays the timeline out.
  const aspectSignature = React.useMemo(
    () => aspectHash(items),
    // aspectVersion: re-read learned aspect ratios after thumbnails load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, aspectVersion]
  )
  const layout = React.useMemo(
    () =>
      buildTimeline(items, aspectOf, itemDate, {
        width,
        gap,
        targetHeight: targetRowHeight(width),
        ...metrics,
      }),
    // aspectSignature stands for the learned ratios aspectOf reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      items,
      width,
      gap,
      metrics.dayHeight,
      metrics.monthHeight,
      metrics.monthGapHeight,
      aspectSignature,
    ]
  )
  React.useEffect(() => onLayout?.(layout.items), [layout.items, onLayout])

  const indexOf = React.useMemo(
    () => new Map(layout.items.map((item, i) => [item.key, i])),
    [layout.items]
  )
  const rowOfItem = React.useMemo(() => {
    const map = new Map<string, number>()
    layout.rows.forEach((row, rowIndex) => {
      if (row.kind !== "photos") return
      for (let i = 0; i < row.widths.length; i++)
        map.set(layout.items[row.start + i]!.key, rowIndex)
    })
    return map
  }, [layout])

  const scrollMargin = useScrollMargin(element, scroller)
  const virtualizer = useVirtualizer({
    count: layout.rows.length,
    getScrollElement: () => scroller,
    estimateSize: (index) => layout.rows[index]!.height,
    getItemKey: (index) => layout.rows[index]!.key,
    overscan: 6,
    scrollMargin,
    // Let React batch scroll updates instead of rendering synchronously on every scroll event.
    useFlushSync: false,
  })
  React.useLayoutEffect(() => virtualizer.measure(), [layout, virtualizer])

  /*
   * Scroll anchoring: when pages stream in, rows re-justify or the width changes, the photo at the
   * top of the viewport stays where it was (found in the previous layout, then in the new one).
   */
  const previousLayout = React.useRef(layout)
  React.useLayoutEffect(() => {
    const before = previousLayout.current
    previousLayout.current = layout
    if (before === layout) return
    const y = scroller.scrollTop - scrollMargin
    if (y < 80) return
    let i = Math.max(0, lastAtOrAbove(before.rows, y))
    while (i < before.rows.length && before.rows[i]!.kind !== "photos") i++
    const row = before.rows[i]
    if (!row || row.kind !== "photos") return
    const rowIndex = rowOfItem.get(before.items[row.start]!.key)
    if (rowIndex === undefined) return
    const delta = layout.rows[rowIndex]!.top - row.top
    if (Math.abs(delta) >= 1) scroller.scrollTop += delta
  }, [layout, rowOfItem, scroller, scrollMargin])

  /* Selection */
  const anchorIndex = React.useRef<number | null>(null)
  const toggle = useStableHandler((item: ListItem) => {
    const next = new Set(selected)
    if (next.has(item.key)) next.delete(item.key)
    else next.add(item.key)
    anchorIndex.current = indexOf.get(item.key) ?? null
    onSelectedChange(next)
  })
  const toggleDay = useStableHandler((row: DayRow) => {
    const keys = layout.items.slice(row.start, row.end).map((item) => item.key)
    const all = keys.every((key) => selected.has(key))
    const next = new Set(selected)
    for (const key of keys) {
      if (all) next.delete(key)
      else next.add(key)
    }
    onSelectedChange(next)
  })

  const onTileClick = useStableHandler(
    (item: ListItem, event: React.MouseEvent<HTMLElement>) => {
      const index = indexOf.get(item.key) ?? 0
      if (event.shiftKey && anchorIndex.current !== null) {
        const [from, to] = [
          Math.min(anchorIndex.current, index),
          Math.max(anchorIndex.current, index),
        ]
        const next = new Set(selected)
        for (let i = from; i <= to; i++) next.add(layout.items[i]!.key)
        onSelectedChange(next)
        return
      }
      if (event.metaKey || event.ctrlKey || selecting || selected.size > 0) {
        toggle(item)
        return
      }
      openPreview({
        item,
        items: layout.items,
        folder: parentKey(item.key),
        origin: event.currentTarget,
      })
    }
  )

  /* Context menu: acts on the selection when the item is part of it, else on the item alone. */
  const [menuCtx, setMenuCtx] = React.useState<FileActionContext>({
    folder: "",
    items: [],
    surface: "context",
  })
  const byKey = React.useMemo(
    () => new Map(layout.items.map((item) => [item.key, item])),
    [layout.items]
  )
  const prepareMenu = (target: EventTarget | null): boolean => {
    const key = (target as HTMLElement | null)?.closest<HTMLElement>(
      "[data-key]"
    )?.dataset.key
    const item = key ? byKey.get(key) : undefined
    if (!item) return false
    if (selected.has(item.key)) {
      setMenuCtx({
        folder: "",
        items: layout.items.filter((entry) => selected.has(entry.key)),
        surface: "context",
      })
    } else {
      onSelectedChange(new Set([item.key]))
      anchorIndex.current = indexOf.get(item.key) ?? null
      setMenuCtx({
        folder: parentKey(item.key),
        items: [item],
        surface: "context",
      })
    }
    return true
  }
  const [menuOpen, setMenuOpen] = React.useState(false)
  const menuTarget = React.useRef(false)

  const showChecks = selecting || selected.size > 0
  const renderDay = (row: DayRow) => (
    <DayHeading
      row={row}
      items={layout.items}
      selected={selected}
      selecting={showChecks}
      onToggleDay={toggleDay}
    />
  )

  return (
    <div className="relative">
      {width > 0 ? (
        <PinnedDay
          layout={layout}
          scroller={scroller}
          scrollMargin={scrollMargin}
          dayHeight={metrics.dayHeight}
          render={renderDay}
        />
      ) : null}
      {pointerFine && width >= 640 && layout.months.length > 1 ? (
        <div className="pointer-events-none sticky top-0 z-30 h-0">
          <div className="absolute top-0 -right-4 sm:-right-6 lg:-right-10">
            <Scrubber
              months={layout.months}
              height={layout.height}
              scroller={scroller}
              scrollMargin={scrollMargin}
            />
          </div>
        </div>
      ) : null}
      <ContextMenu
        open={menuOpen}
        onOpenChange={(next) => {
          if (next && !menuTarget.current) return
          setMenuOpen(next)
        }}
      >
        <ContextMenuTrigger
          render={
            <div
              ref={ref}
              className="relative w-full"
              style={{ height: layout.height }}
              onContextMenuCapture={(event) => {
                menuTarget.current = prepareMenu(event.target)
              }}
            />
          }
        >
          {virtualizer.getVirtualItems().map((virtualRow) => {
            const row = layout.rows[virtualRow.index]!
            const y = virtualRow.start - scrollMargin
            if (row.kind === "month") {
              return (
                <div
                  key={row.key}
                  className="absolute inset-x-0 top-0 flex items-end pb-2"
                  style={{
                    height: row.height,
                    transform: `translateY(${y}px)`,
                  }}
                >
                  <h2 className="text-[1.375rem] leading-none font-semibold tracking-[-0.02em] sm:text-2xl">
                    {monthLabel(row.date, locale)}
                  </h2>
                  <span className="mb-0.5 ml-3 numeric text-[0.8125rem] text-muted-foreground">
                    {t("media.photosCount", {
                      count: formatNumber(row.count, locale),
                    })}
                  </span>
                </div>
              )
            }
            if (row.kind === "day") {
              return (
                <div
                  key={row.key}
                  className="absolute inset-x-0 top-0 flex items-center"
                  style={{
                    height: row.height,
                    transform: `translateY(${y}px)`,
                  }}
                >
                  {renderDay(row)}
                </div>
              )
            }
            return (
              <div
                key={row.key}
                className="absolute inset-x-0 top-0"
                style={{
                  height: row.photoHeight,
                  transform: `translateY(${y}px)`,
                }}
              >
                <PhotoRow
                  row={row}
                  items={layout.items}
                  selected={selected}
                  selecting={showChecks}
                  onTileClick={onTileClick}
                  onToggle={toggle}
                />
              </div>
            )
          })}
        </ContextMenuTrigger>
        <ContextMenuContent className="w-60">
          <FileActionMenuItems ctx={menuCtx} kind="context" />
        </ContextMenuContent>
      </ContextMenu>
    </div>
  )
}
