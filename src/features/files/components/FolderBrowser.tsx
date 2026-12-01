import * as React from "react"

import { useScrollContainer } from "@/components/scroll-container"
import { openPreview } from "@/features/media"
import type { FileActionContext } from "@/lib/file-actions"
import { useLocale, useT } from "@/lib/i18n"
import { usePrefs, type ViewMode } from "@/lib/prefs"
import { cn } from "@/lib/utils"

import {
  focusItem,
  useBrowserKeyboard,
  useClipboardEvents,
  useExternalDrop,
  useItemInteractions,
  useLatest,
  useLongPress,
  useMarquee,
  useTouchSelection,
  type BrowserModel,
  type NavHandle,
} from "../hooks/use-browser"
import { useFolder } from "../hooks/use-folder"
import {
  clearPendingReveal,
  onRevealRequest,
  peekPendingReveal,
} from "../model/navigation"
import {
  clearSelection,
  EMPTY_SELECTION,
  orderedSelection,
  pruneSelection,
  selectAll,
  selectOnly,
  type SelectionState,
} from "../model/selection"
import { useFileClipboard } from "../model/stores"
import { sortItems } from "../sort"
import { ItemInteractionProvider } from "./browser-context"
import { DropOverlay } from "./DropOverlay"
import { FileBrowserContextMenu } from "./FileBrowserContextMenu"
import { FileGrid } from "./FileGrid"
import { FileList } from "./FileList"
import { FolderEmpty, FolderError, FolderSkeleton } from "./FileStates"
import { FilesToolbar } from "./FilesToolbar"
import { InspectorDock } from "./Inspector"
import { ItemActionSheet } from "./ItemActionSheet"
import { PhotoView } from "./PhotoView"
import { SelectionBar } from "./SelectionBar"

const NO_KEYS: ReadonlySet<string> = new Set()

/**
 * The file browser for one folder: listing, selection, keyboard, clipboard, marquee, drag and
 * drop, menus and the details dock. Keyed by folder, so every folder starts with a fresh selection.
 */
export function FolderBrowser({
  folder,
  view,
  onViewChange,
  preview,
  onPreviewHandled,
}: {
  folder: string
  view: ViewMode
  onViewChange: (view: ViewMode) => void
  /** `?preview=` key to open once the listing has it. */
  preview?: string
  onPreviewHandled: () => void
}) {
  const t = useT()
  const locale = useLocale()
  const density = usePrefs((state) => state.density)
  const sort = usePrefs((state) => state.sort)
  const order = usePrefs((state) => state.order)
  const scroller = useScrollContainer()

  const listing = useFolder(folder)
  const items = React.useMemo(
    () => sortItems(listing.items, sort, order, locale),
    [listing.items, sort, order, locale]
  )
  const keys = React.useMemo(() => items.map((item) => item.key), [items])
  const byKey = React.useMemo(
    () => new Map(items.map((item) => [item.key, item])),
    [items]
  )
  const counts = React.useMemo(() => {
    let folders = 0
    for (const item of items) if (item.isDir) folders++
    return { folders, files: items.length - folders }
  }, [items])

  const [rawSelection, setSelection] =
    React.useState<SelectionState>(EMPTY_SELECTION)
  // Keys that disappeared (moved, deleted, renamed) leave the selection.
  const selection = React.useMemo(
    () => pruneSelection(rawSelection, new Set(keys)),
    [rawSelection, keys]
  )
  const selectedItems = React.useMemo(
    () => orderedSelection(selection, keys).map((key) => byKey.get(key)!),
    [selection, keys, byKey]
  )

  const clipboardOp = useFileClipboard((state) => state.op)
  const clipboardKeys = useFileClipboard((state) => state.keys)
  const cut = React.useMemo(
    () => (clipboardOp === "cut" ? new Set(clipboardKeys) : NO_KEYS),
    [clipboardOp, clipboardKeys]
  )

  const navRef = React.useRef<NavHandle | null>(null)
  const containerRef = React.useRef<HTMLDivElement | null>(null)
  const model = useLatest<BrowserModel>({
    folder,
    items,
    order: keys,
    byKey,
    selection,
    setSelection,
    selectedItems,
    navRef,
    containerRef,
  })

  /* touch: tap opens; long-press selects and opens the action sheet; taps then toggle ------------ */
  const pointerType = React.useRef("mouse")
  const touch = useTouchSelection(model)
  const selecting = touch.selecting && selection.selected.size > 0

  const interaction = useItemInteractions(model, {
    pointerType,
    selecting: touch.selectingRef,
    setSelecting: touch.setSelecting,
    openSheet: touch.openSheet,
  })
  useBrowserKeyboard(model)
  useClipboardEvents(model)
  useLongPress(containerRef, touch.onLongPress)
  const marquee = useMarquee(model, scroller, true)
  const externalDrag = useExternalDrop(model)

  /* reveal (⌘↑, search results, "Show in folder") and ?preview= ---------------------------------- */
  const [reveal, setReveal] = React.useState(() => peekPendingReveal(folder))
  React.useEffect(
    () =>
      onRevealRequest(() => {
        const key = peekPendingReveal(folder)
        if (key) setReveal(key)
      }),
    [folder]
  )
  const target = reveal ?? preview ?? null
  const targetItem = target ? byKey.get(target) : undefined
  const settled = !listing.isPending && (listing.isComplete || listing.isError)
  React.useEffect(() => {
    if (!target || (!targetItem && !settled)) return
    // Next frame: the view has mounted and measured the listing by then.
    const frame = requestAnimationFrame(() => {
      if (targetItem) {
        setSelection((state) => selectOnly(state, targetItem.key))
        navRef.current?.scrollToKey(targetItem.key)
        focusItem(containerRef.current, targetItem.key)
        if (target === preview && !targetItem.isDir) {
          openPreview({
            item: targetItem,
            items: items.filter((item) => !item.isDir),
            folder,
          })
        }
      }
      if (target === preview) {
        onPreviewHandled()
      } else {
        clearPendingReveal(target)
        setReveal(null)
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [target, targetItem, settled, preview, onPreviewHandled, items, folder])

  /* render ---------------------------------------------------------------------------------------- */
  const selectionCtx = React.useMemo<FileActionContext>(
    () => ({ folder, items: selectedItems, surface: "selection" }),
    [folder, selectedItems]
  )
  const tabStop = selection.focus ?? keys[0] ?? null
  const viewProps = {
    items,
    density,
    selection: selection.selected,
    focusKey: tabStop,
    cut,
    selecting,
    navRef,
    "aria-label": t("files.itemsLabel"),
  }

  let content: React.ReactNode
  if (listing.isPending) {
    content = <FolderSkeleton view={view} density={density} />
  } else if (listing.isError && items.length === 0) {
    content = (
      <FolderError
        error={listing.error}
        onRetry={() => void listing.refetch()}
      />
    )
  } else if (items.length === 0) {
    content = <FolderEmpty folder={folder} />
  } else if (view === "list") {
    content = <FileList {...viewProps} />
  } else if (view === "photos") {
    content = <PhotoView {...viewProps} />
  } else {
    content = <FileGrid {...viewProps} />
  }

  return (
    <ItemInteractionProvider value={interaction}>
      <div
        className="flex min-h-full"
        onPointerDownCapture={(event) => {
          pointerType.current = event.pointerType
        }}
      >
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="px-4 pt-4 sm:px-6 md:pt-5 lg:px-8">
            <FilesToolbar
              folders={counts.folders}
              files={counts.files}
              ready={!listing.isPending && items.length > 0}
              loadingMore={!listing.isPending && !listing.isComplete}
              view={view}
              onViewChange={onViewChange}
            />
          </div>
          <FileBrowserContextMenu
            folder={folder}
            byKey={byKey}
            interaction={interaction}
            pointerType={pointerType}
            onEmptySpace={() => setSelection(clearSelection)}
            className="flex flex-1 flex-col"
          >
            <div
              ref={containerRef}
              onPointerDown={marquee.onPointerDown}
              className={cn(
                "relative flex-1 px-4 pb-32 select-none sm:px-6 md:pb-12 lg:px-8",
                marquee.rect && "[&_[data-key]]:pointer-events-none"
              )}
            >
              {content}
              {marquee.rect ? (
                <div
                  aria-hidden
                  className="pointer-events-none absolute z-20 rounded-lg bg-brand/10 ring-1 ring-brand/60"
                  style={{
                    left: marquee.rect.x,
                    top: marquee.rect.y,
                    width: marquee.rect.width,
                    height: marquee.rect.height,
                  }}
                />
              ) : null}
            </div>
          </FileBrowserContextMenu>
          <SelectionBar
            ctx={selectionCtx}
            total={items.length}
            onClear={() => setSelection(clearSelection)}
            onSelectAll={() => setSelection((state) => selectAll(state, keys))}
          />
        </div>
        <InspectorDock items={selectedItems} />
      </div>

      <DropOverlay active={externalDrag} folder={folder} />
      <ItemActionSheet
        ctx={touch.sheet?.ctx ?? null}
        open={touch.sheet?.open ?? false}
        onOpenChange={touch.setSheetOpen}
        onAction={() => {
          setSelection(clearSelection)
          touch.setSelecting(false)
        }}
      />
    </ItemInteractionProvider>
  )
}
