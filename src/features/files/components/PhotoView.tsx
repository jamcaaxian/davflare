import * as React from "react"
import { CheckIcon } from "lucide-react"
import type { ListItem } from "@shared/api"

import { useScrollContainer } from "@/components/scroll-container"
import { PhotoGrid } from "@/features/media"
import { useElementSize } from "@/hooks/use-element-size"
import { useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { chunkLayout, mergeMountedRows, type NavRow } from "../model/grid-nav"
import { useItemInteraction } from "./browser-context"
import { FolderCard } from "./FileCard"
import { folderColumns, gridMetrics, type FileViewProps } from "./FileGrid"

/** Rough tiles per justified row, for rows that are not mounted (PageUp/PageDown, Home/End). */
function estimatedColumns(width: number): number {
  return Math.max(2, Math.round(width / 220))
}

/** Rows of tiles currently mounted in the photo wall, with their horizontal centres. */
function mountedPhotoRows(container: HTMLElement): NavRow[] {
  const rows = new Map<
    Element,
    { keys: string[]; centers: number[]; top: number }
  >()
  for (const tile of container.querySelectorAll<HTMLElement>(
    "[data-photo-wall] [data-key]"
  )) {
    const parent = tile.parentElement
    if (!parent) continue
    const box = tile.getBoundingClientRect()
    const row = rows.get(parent) ?? { keys: [], centers: [], top: box.top }
    row.keys.push(tile.dataset.key!)
    row.centers.push(box.left + box.width / 2)
    rows.set(parent, row)
  }
  return [...rows.values()]
    .sort((a, b) => a.top - b.top)
    .map((row) => ({
      keys: row.keys,
      centers: row.centers,
      columns: row.keys.length,
    }))
}

/**
 * The browser's photo wall: folders as chips on top, then every file in the media feature's
 * justified `PhotoGrid`, wired to the browser's selection, menus, drag and keyboard.
 */
export function PhotoView({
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
  const interaction = useItemInteraction()
  const scroller = useScrollContainer()
  const [sizeRef, { width }] = useElementSize<HTMLDivElement>()
  const wallRef = React.useRef<HTMLDivElement | null>(null)
  const pressedKey = React.useRef<string | null>(null)
  const folders = React.useMemo(
    () => items.filter((item) => item.isDir),
    [items]
  )
  const files = React.useMemo(
    () => items.filter((item) => !item.isDir),
    [items]
  )
  const byKey = React.useMemo(
    () => new Map(files.map((item) => [item.key, item])),
    [files]
  )
  const gap = gridMetrics(width, density).columnGap
  const chipColumns = folderColumns(width, density, gap)

  // Keyboard model: folder rows as laid out, then the justified rows (measured where mounted).
  React.useEffect(() => {
    const fileKeys = files.map((item) => item.key)
    const folderRows = chunkLayout(
      folders.map((item) => item.key),
      chipColumns
    )
    navRef.current = {
      get layout() {
        const wall = wallRef.current
        const photoRows = wall
          ? mergeMountedRows(
              fileKeys,
              mountedPhotoRows(wall),
              estimatedColumns(width)
            )
          : []
        return [...folderRows, ...photoRows]
      },
      scrollToKey(key) {
        const element =
          wallRef.current?.parentElement?.querySelector<HTMLElement>(
            `[data-key="${CSS.escape(key)}"]`
          )
        if (element) {
          element.scrollIntoView({ block: "nearest" })
          return
        }
        // Not mounted: jump to its estimated position, then settle once the row renders.
        const index = fileKeys.indexOf(key)
        const wall = wallRef.current
        if (index < 0 || !wall || !scroller) return
        const wallTop =
          wall.getBoundingClientRect().top -
          scroller.getBoundingClientRect().top +
          scroller.scrollTop
        scroller.scrollTop =
          wallTop +
          (index / Math.max(1, fileKeys.length)) * wall.offsetHeight -
          scroller.clientHeight / 2
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            wall
              .querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)
              ?.scrollIntoView({ block: "nearest" })
          )
        )
      },
      get pageRows() {
        return Math.max(1, Math.floor((scroller?.clientHeight ?? 600) / 200))
      },
    }
  }, [navRef, files, folders, chipColumns, width, scroller])

  // Roving tab stop for tiles the media grid renders (it does not manage tabIndex itself).
  React.useEffect(() => {
    const wall = wallRef.current
    if (!wall) return
    const apply = () => {
      for (const tile of wall.querySelectorAll<HTMLElement>("[data-key]")) {
        const tabIndex = tile.dataset.key === focusKey ? 0 : -1
        if (tile.tabIndex !== tabIndex) tile.tabIndex = tabIndex
        tile.style.setProperty("-webkit-touch-callout", "none")
      }
    }
    apply()
    const observer = new MutationObserver(apply)
    observer.observe(wall, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [focusKey, files])

  const itemFrom = (
    target: EventTarget | null
  ): [ListItem, HTMLElement] | null => {
    const element = (target as HTMLElement | null)?.closest<HTMLElement>(
      "[data-key]"
    )
    const item = element ? byKey.get(element.dataset.key!) : undefined
    return item && element ? [item, element] : null
  }

  const isSelected = React.useCallback(
    (key: string) => selection.has(key),
    [selection]
  )

  return (
    <div
      ref={sizeRef}
      role="listbox"
      aria-multiselectable
      aria-label={label}
      className="w-full"
    >
      {folders.length ? (
        <section className="mb-6">
          {files.length ? (
            <SectionHeader>{t("files.sectionFolders")}</SectionHeader>
          ) : null}
          <div
            role="presentation"
            className="grid"
            style={{
              gridTemplateColumns: `repeat(${chipColumns}, minmax(0, 1fr))`,
              gap,
            }}
          >
            {folders.map((item) => (
              <FolderCard
                key={item.key}
                item={item}
                selected={selection.has(item.key)}
                focused={focusKey === item.key}
                cut={cut.has(item.key)}
                selecting={selecting}
              />
            ))}
          </div>
        </section>
      ) : null}
      {files.length ? (
        <section>
          {folders.length ? (
            <SectionHeader>{t("files.sectionPhotos")}</SectionHeader>
          ) : null}
          <div
            ref={wallRef}
            data-photo-wall
            role="presentation"
            onPointerDownCapture={(event) => {
              const hit = itemFrom(event.target)
              pressedKey.current = hit ? hit[0].key : null
              // Only a press on a tile may start a drag (empty gaps start a marquee instead).
              event.currentTarget.draggable = Boolean(
                hit && interaction?.canDrag
              )
            }}
            onDoubleClick={(event) => {
              const hit = itemFrom(event.target)
              // Touch opens on a single tap already.
              if (
                !hit ||
                !interaction?.canDrag ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey
              )
                return
              interaction.open(hit[0], hit[1])
            }}
            onFocusCapture={(event) => {
              const hit = itemFrom(event.target)
              if (hit) interaction?.onFocus(hit[0])
            }}
            onDragStart={(event) => {
              const item = pressedKey.current
                ? byKey.get(pressedKey.current)
                : undefined
              if (!item || !interaction) {
                event.preventDefault()
                return
              }
              interaction.onDragStart(item, event)
            }}
            onDragEnd={() => interaction?.onDragEnd()}
            className="[&_[data-key]]:cursor-default"
          >
            <PhotoGrid
              items={files}
              folder=""
              scrollElement={scroller}
              isSelected={isSelected}
              onItemClick={(item, event) => interaction?.onClick(item, event)}
              renderOverlay={(item) => (
                <PhotoCheck
                  selected={selection.has(item.key)}
                  visible={selecting}
                  cut={cut.has(item.key)}
                  onToggle={() => interaction?.onToggle(item)}
                />
              )}
            />
          </div>
        </section>
      ) : null}
    </div>
  )
}

function SectionHeader({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="px-1 pb-2.5 text-[0.8125rem] font-medium text-muted-foreground">
      {children}
    </h3>
  )
}

/** Selection check drawn over a photo tile (a span: tiles are buttons and cannot nest one). */
function PhotoCheck({
  selected,
  visible,
  cut,
  onToggle,
}: {
  selected: boolean
  visible: boolean
  cut: boolean
  onToggle: () => void
}) {
  return (
    <>
      {cut ? (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-background/55"
        />
      ) : null}
      <span
        aria-hidden
        data-no-long-press
        data-selected={selected || undefined}
        data-visible={visible || undefined}
        onClick={(event) => {
          event.stopPropagation()
          onToggle()
        }}
        onDoubleClick={(event) => event.stopPropagation()}
        className={cn(
          "absolute top-2 left-2 flex size-[1.375rem] items-center justify-center rounded-full",
          "bg-background/70 text-transparent shadow-[0_1px_3px_oklch(0_0_0/0.25)] ring-[1.5px] ring-white/90 backdrop-blur-sm",
          "opacity-0 transition-[opacity,background-color,transform] duration-150 ease-out-strong active:scale-90",
          "group-hover/photo:opacity-100 data-visible:opacity-100",
          "data-selected:bg-brand data-selected:text-brand-foreground data-selected:opacity-100 data-selected:ring-brand"
        )}
      >
        <CheckIcon className="size-3.5" strokeWidth={3} />
      </span>
    </>
  )
}
