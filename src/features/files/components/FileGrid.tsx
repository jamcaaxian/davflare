import * as React from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
import type { ListItem } from "@shared/api"

import { useScrollContainer } from "@/components/scroll-container"
import { useElementSize } from "@/hooks/use-element-size"
import { useT } from "@/lib/i18n"
import type { Density } from "@/lib/prefs"

import type { NavHandle } from "../hooks/use-browser"
import { FileCard, FolderCard } from "./FileCard"

export interface GridMetrics {
  columns: number
  /** Cell width in px. */
  cell: number
  columnGap: number
  rowGap: number
  /** Row pitch in px (card + row gap). */
  rowHeight: number
}

/** File card = 6px padding + square preview + 10px gap + 38px text + 6px padding. */
const CARD_CHROME = 48
const FOLDER_HEIGHT = 56
const HEADER_HEIGHT = 40

export function gridMetrics(width: number, density: Density): GridMetrics {
  const min = density === "compact" ? 124 : 164
  const columnGap = density === "compact" ? 6 : 12
  const rowGap = density === "compact" ? 6 : 14
  const columns = Math.max(
    2,
    Math.floor((width + columnGap) / (min + columnGap))
  )
  const cell = width > 0 ? (width - columnGap * (columns - 1)) / columns : min
  return {
    columns,
    cell,
    columnGap,
    rowGap,
    rowHeight: Math.round(cell + CARD_CHROME + rowGap),
  }
}

/** Folder chips are wider and short: names matter more than pictures. */
export function folderColumns(
  width: number,
  density: Density,
  gap: number
): number {
  const min = density === "compact" ? 176 : 212
  return Math.max(2, Math.floor((width + gap) / (min + gap)))
}

type GridRow =
  | { kind: "header"; label: "folders" | "files"; height: number }
  | { kind: "folders"; items: ListItem[]; height: number; columns: number }
  | { kind: "files"; items: ListItem[]; height: number; columns: number }

function chunk<T>(items: readonly T[], size: number): T[][] {
  const rows: T[][] = []
  for (let i = 0; i < items.length; i += size)
    rows.push(items.slice(i, i + size))
  return rows
}

/** Folders first as compact chips, then files as tiles; headers only when both are present. */
export function buildGridRows(
  items: readonly ListItem[],
  width: number,
  density: Density
): GridRow[] {
  const metrics = gridMetrics(width, density)
  const folders = items.filter((item) => item.isDir)
  const files = items.filter((item) => !item.isDir)
  const both = folders.length > 0 && files.length > 0
  const rows: GridRow[] = []
  if (folders.length) {
    const columns = folderColumns(width, density, metrics.columnGap)
    if (both)
      rows.push({ kind: "header", label: "folders", height: HEADER_HEIGHT })
    for (const group of chunk(folders, columns))
      rows.push({
        kind: "folders",
        items: group,
        height: FOLDER_HEIGHT + metrics.columnGap,
        columns,
      })
  }
  if (files.length) {
    if (both)
      rows.push({ kind: "header", label: "files", height: HEADER_HEIGHT + 8 })
    for (const group of chunk(files, metrics.columns))
      rows.push({
        kind: "files",
        items: group,
        height: metrics.rowHeight,
        columns: metrics.columns,
      })
  }
  return rows
}

/** Offset of `element` from the top of the scroll container's content. */
export function useScrollMargin(
  element: HTMLElement | null,
  scroller: HTMLElement | null
) {
  const [margin, setMargin] = React.useState(0)
  React.useLayoutEffect(() => {
    if (!element || !scroller) return
    const measure = () => {
      const next = Math.round(
        element.getBoundingClientRect().top -
          scroller.getBoundingClientRect().top +
          scroller.scrollTop
      )
      setMargin((previous) => (previous === next ? previous : next))
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(scroller)
    if (scroller.firstElementChild) observer.observe(scroller.firstElementChild)
    return () => observer.disconnect()
  }, [element, scroller])
  return margin
}

export interface FileViewProps {
  items: readonly ListItem[]
  density: Density
  selection: ReadonlySet<string>
  /** The roving tab stop (keyboard focus, else the first item). */
  focusKey: string | null
  cut: ReadonlySet<string>
  /** Touch selection mode. */
  selecting: boolean
  navRef: React.RefObject<NavHandle | null>
  "aria-label"?: string
}

/** Virtualised, responsive grid: only visible rows are mounted, at any folder size. */
export function FileGrid({
  items,
  density,
  selection,
  focusKey,
  cut,
  selecting,
  navRef,
  "aria-label": label,
}: FileViewProps) {
  const t = useT()
  const scroller = useScrollContainer()
  const [sizeRef, { width }] = useElementSize<HTMLDivElement>()
  const [element, setElement] = React.useState<HTMLDivElement | null>(null)
  const ref = React.useCallback(
    (node: HTMLDivElement | null) => {
      sizeRef(node)
      setElement(node)
    },
    [sizeRef]
  )
  const metrics = gridMetrics(width, density)
  const rows = React.useMemo(
    () => buildGridRows(items, width, density),
    [items, width, density]
  )
  const scrollMargin = useScrollMargin(element, scroller)

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller,
    estimateSize: (index) => rows[index]?.height ?? metrics.rowHeight,
    overscan: 4,
    scrollMargin,
  })

  React.useEffect(() => {
    virtualizer.measure()
  }, [virtualizer, rows])

  React.useEffect(() => {
    navRef.current = {
      layout: rows.flatMap((row) =>
        row.kind === "header"
          ? []
          : [{ keys: row.items.map((item) => item.key), columns: row.columns }]
      ),
      scrollToKey: (key) => {
        const index = rows.findIndex(
          (row) =>
            row.kind !== "header" && row.items.some((item) => item.key === key)
        )
        if (index >= 0) virtualizer.scrollToIndex(index, { align: "auto" })
      },
      pageRows: Math.max(
        1,
        Math.floor((scroller?.clientHeight ?? 600) / metrics.rowHeight)
      ),
    }
  }, [navRef, rows, virtualizer, scroller, metrics.rowHeight])

  return (
    <div
      ref={ref}
      role="listbox"
      aria-multiselectable
      aria-label={label}
      className="relative w-full outline-none"
      style={{ height: width > 0 ? virtualizer.getTotalSize() : undefined }}
    >
      {width > 0
        ? virtualizer.getVirtualItems().map((virtualRow) => {
            const row = rows[virtualRow.index]
            const style: React.CSSProperties = {
              transform: `translateY(${virtualRow.start - scrollMargin}px)`,
            }
            if (row.kind === "header") {
              return (
                <div
                  key={virtualRow.key}
                  role="presentation"
                  className="absolute inset-x-0 top-0 flex items-end px-1 pb-2.5 text-[0.8125rem] font-medium text-muted-foreground"
                  style={{ ...style, height: row.height }}
                >
                  {row.label === "folders"
                    ? t("files.sectionFolders")
                    : t("files.sectionFiles")}
                </div>
              )
            }
            const Card = row.kind === "folders" ? FolderCard : FileCard
            return (
              <div
                key={virtualRow.key}
                role="presentation"
                className="absolute inset-x-0 top-0 grid"
                style={{
                  ...style,
                  gridTemplateColumns: `repeat(${row.columns}, minmax(0, 1fr))`,
                  columnGap: metrics.columnGap,
                }}
              >
                {row.items.map((item) => (
                  <div key={item.key} role="presentation" className="min-w-0">
                    <Card
                      item={item}
                      selected={selection.has(item.key)}
                      focused={focusKey === item.key}
                      cut={cut.has(item.key)}
                      selecting={selecting}
                    />
                  </div>
                ))}
              </div>
            )
          })
        : null}
    </div>
  )
}
