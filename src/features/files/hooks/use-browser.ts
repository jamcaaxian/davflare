import * as React from "react"
import { toast } from "sonner"
import type { ListItem } from "@shared/api"

import { openPreview } from "@/features/media"
import { enqueueUpload } from "@/features/transfers"
import type { FileActionContext } from "@/lib/file-actions"
import { intlLocale, translate, useLocale } from "@/lib/i18n"
import { appOrigin, parentKey } from "@/lib/paths"

import type { ItemInteraction } from "../components/browser-context"
import {
  confirmDeletePermanently,
  openInspector,
  openNewFolderDialog,
  openRenameDialog,
} from "../components/dialogs/store"
import {
  CLIPBOARD_MIME,
  clipboardPayload,
  clipboardText,
  namePastedFiles,
  resolvePaste,
} from "../model/clipboard"
import {
  endItemDrag,
  startItemDrag,
  uploadCollected,
  useDragState,
} from "../model/drag"
import { isExternalFileDrag, snapshotDrop } from "../model/drop"
import {
  NAV_KEYS,
  navigateGrid,
  typeAheadMatch,
  type NavRow,
} from "../model/grid-nav"
import { goToFolder, openItem } from "../model/navigation"
import { pasteInto, trashItems } from "../model/operations"
import type { ClipboardOp } from "../model/paste-plan"
import {
  clearSelection,
  clickSelect,
  marqueeSelection,
  moveTo,
  orderedSelection,
  selectAll,
  selectOnly,
  toggleKey,
  type SelectionState,
} from "../model/selection"
import { useFileClipboard, useInspector } from "../model/stores"

/** What keyboard navigation needs from the view on screen. */
export interface NavHandle {
  /** Rows of keys as laid out right now (may be computed on read). */
  readonly layout: NavRow[]
  /** Brings `key` into view (virtualised views mount it first). */
  scrollToKey: (key: string) => void
  /** Rows per screen, for PageUp/PageDown. */
  readonly pageRows: number
}

/** Everything the browser's behaviours read; refreshed every render through a ref. */
export interface BrowserModel {
  folder: string
  items: readonly ListItem[]
  order: readonly string[]
  byKey: ReadonlyMap<string, ListItem>
  selection: SelectionState
  setSelection: React.Dispatch<React.SetStateAction<SelectionState>>
  selectedItems: readonly ListItem[]
  navRef: React.RefObject<NavHandle | null>
  containerRef: React.RefObject<HTMLDivElement | null>
}

export function useLatest<T>(value: T): React.RefObject<T> {
  const ref = React.useRef(value)
  React.useLayoutEffect(() => {
    ref.current = value
  })
  return ref
}

/* ---------------------------------------------------------------------------------------------- */

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.isContentEditable ||
    !!target.closest("input, textarea, select, [contenteditable='true']")
  )
}

/** An overlay (dialog, menu, drawer) owns the keyboard while it is open. */
function overlayOpen(): boolean {
  return !!document.querySelector(
    "[data-slot='dialog-content'],[data-slot='alert-dialog-content'],[data-slot='drawer-content'],[role='menu']"
  )
}

/** Keyboard and clipboard act when the browser (or nothing in particular) has focus. */
function inScope(container: HTMLElement | null): boolean {
  if (overlayOpen()) return false
  const active = document.activeElement
  if (!active || active === document.body || active.id === "app-main")
    return true
  return !!container?.contains(active)
}

/** Moves DOM focus to an item (two frames: the virtualiser mounts the row after scrolling). */
export function focusItem(container: HTMLElement | null, key: string) {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      container
        ?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)
        ?.focus({ preventScroll: true })
    })
  )
}

function finePointer(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(pointer: fine)").matches === true
  )
}

/* ---------------------------------------------------------------------------------------------- */
/* Pointer interaction on items                                                                    */

export function useItemInteractions(
  model: React.RefObject<BrowserModel>,
  {
    pointerType,
    selecting,
    setSelecting,
    openSheet,
  }: {
    pointerType: React.RefObject<string>
    selecting: React.RefObject<boolean>
    setSelecting: (value: boolean) => void
    openSheet: (item: ListItem) => void
  }
): ItemInteraction {
  return React.useMemo<ItemInteraction>(() => {
    const open = (item: ListItem, origin?: HTMLElement | null) =>
      openItem(item, { siblings: model.current.items, origin })
    return {
      onClick(item, event) {
        const m = model.current
        if (pointerType.current === "touch") {
          // Selection mode ends by itself once nothing is selected any more.
          if (selecting.current && m.selection.selected.size > 0)
            m.setSelection((state) => toggleKey(state, item.key))
          else open(item, event.currentTarget)
          return
        }
        m.setSelection((state) =>
          clickSelect(
            state,
            item.key,
            { toggle: event.metaKey || event.ctrlKey, range: event.shiftKey },
            m.order
          )
        )
      },
      onDoubleClick(item, event) {
        if (
          pointerType.current === "touch" ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey
        )
          return
        open(item, event.currentTarget)
      },
      open,
      onToggle(item) {
        model.current.setSelection((state) => toggleKey(state, item.key))
        if (pointerType.current === "touch") setSelecting(true)
      },
      onFocus(item) {
        model.current.setSelection((state) =>
          state.focus === item.key ? state : { ...state, focus: item.key }
        )
      },
      onDragStart(item, event) {
        const m = model.current
        const inSelection = m.selection.selected.has(item.key)
        if (!inSelection) m.setSelection((state) => selectOnly(state, item.key))
        startItemDrag(event, inSelection ? m.selectedItems : [item])
      },
      onDragEnd: endItemDrag,
      menuContext(item) {
        const m = model.current
        const items = m.selection.selected.has(item.key)
          ? m.selectedItems
          : [item]
        return { folder: m.folder, items, surface: "context" }
      },
      prepareMenu(item) {
        const m = model.current
        if (!m.selection.selected.has(item.key))
          m.setSelection((state) => selectOnly(state, item.key))
      },
      openSheet,
      canDrag: finePointer(),
    }
  }, [model, pointerType, selecting, setSelecting, openSheet])
}

/* ---------------------------------------------------------------------------------------------- */
/* Touch selection mode and the action sheet                                                      */

export interface SheetState {
  ctx: FileActionContext
  open: boolean
}

/**
 * Phones: a long-press selects the item (entering selection mode, where taps toggle) and opens the
 * action sheet for the selection; ⋯ opens the sheet for one item without selecting it.
 */
export function useTouchSelection(model: React.RefObject<BrowserModel>) {
  const [selecting, setSelecting] = React.useState(false)
  const selectingRef = useLatest(selecting)
  const [sheet, setSheet] = React.useState<SheetState | null>(null)

  const openSheet = React.useCallback(
    (item: ListItem) => {
      const m = model.current
      const items = m.selection.selected.has(item.key)
        ? m.selectedItems
        : [item]
      setSheet({
        ctx: { folder: m.folder, items, surface: "context" },
        open: true,
      })
    },
    [model]
  )

  const onLongPress = React.useCallback(
    (key: string) => {
      const m = model.current
      if (!m.byKey.has(key)) return
      const next = m.selection.selected.has(key)
        ? m.selection
        : selectingRef.current && m.selection.selected.size > 0
          ? toggleKey(m.selection, key)
          : selectOnly(m.selection, key)
      m.setSelection(next)
      setSelecting(true)
      const items = orderedSelection(next, m.order).map((each) =>
        m.byKey.get(each)!
      )
      setSheet({
        ctx: { folder: m.folder, items, surface: "context" },
        open: true,
      })
    },
    [model, selectingRef]
  )

  const setSheetOpen = React.useCallback(
    (open: boolean) =>
      setSheet((current) => (current ? { ...current, open } : current)),
    []
  )

  return {
    selecting,
    setSelecting,
    selectingRef,
    sheet,
    setSheetOpen,
    openSheet,
    onLongPress,
  }
}

/* ---------------------------------------------------------------------------------------------- */
/* Long-press on touch: haptic tick, then the item's menu (iOS never fires contextmenu).           */

const LONG_PRESS_MS = 450
const LONG_PRESS_SLOP = 10

export function useLongPress(
  containerRef: React.RefObject<HTMLElement | null>,
  onLongPress: (key: string, element: HTMLElement) => void
) {
  const callback = useLatest(onLongPress)
  React.useEffect(() => {
    const container = containerRef.current
    if (!container) return
    let timer: number | undefined
    let start: { x: number; y: number } | null = null
    let fired = false
    let swallowUntil = 0

    const cancel = () => {
      window.clearTimeout(timer)
      timer = undefined
      start = null
    }
    const onDown = (event: PointerEvent) => {
      if (event.pointerType !== "touch") return
      const element = (event.target as HTMLElement).closest<HTMLElement>(
        "[data-key]"
      )
      if (
        !element ||
        (event.target as HTMLElement).closest("[data-no-long-press]")
      )
        return
      fired = false
      start = { x: event.clientX, y: event.clientY }
      timer = window.setTimeout(() => {
        timer = undefined
        fired = true
        navigator.vibrate?.(8)
        callback.current(element.dataset.key!, element)
      }, LONG_PRESS_MS)
    }
    const onMove = (event: PointerEvent) => {
      if (!start) return
      if (
        Math.hypot(event.clientX - start.x, event.clientY - start.y) >
        LONG_PRESS_SLOP
      )
        cancel()
    }
    const onUp = () => {
      // The finger lifting after a long-press must not open the item, nor land on the sheet's
      // backdrop (now under the finger) and close it again.
      if (fired) swallowUntil = Date.now() + 700
      fired = false
      cancel()
    }
    const onClick = (event: MouseEvent) => {
      if (Date.now() > swallowUntil) return
      swallowUntil = 0
      event.preventDefault()
      event.stopPropagation()
    }
    // Android fires its own contextmenu after a long-press; the sheet is already open.
    const onContextMenu = (event: MouseEvent) => {
      if (fired || timer !== undefined) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    container.addEventListener("pointerdown", onDown)
    container.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp, true)
    window.addEventListener("pointercancel", onUp, true)
    window.addEventListener("click", onClick, true)
    container.addEventListener("contextmenu", onContextMenu, true)
    return () => {
      cancel()
      container.removeEventListener("pointerdown", onDown)
      container.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp, true)
      window.removeEventListener("pointercancel", onUp, true)
      window.removeEventListener("click", onClick, true)
      container.removeEventListener("contextmenu", onContextMenu, true)
    }
  }, [containerRef, callback])
}

/* ---------------------------------------------------------------------------------------------- */
/* Keyboard                                                                                        */

function setInAppClipboard(op: ClipboardOp, items: readonly ListItem[]) {
  const payload = clipboardPayload(op, items, appOrigin())
  useFileClipboard.getState().set(op, payload.keys, payload.directories)
  toast(
    translate(op === "cut" ? "files.clipboardCut" : "files.clipboardCopied", {
      count: items.length,
    }),
    {
      id: "files-clipboard",
    }
  )
}

export function useBrowserKeyboard(model: React.RefObject<BrowserModel>) {
  const locale = useLocale()
  const localeRef = useLatest(locale)

  React.useEffect(() => {
    let buffer = ""
    let bufferTimer: number | undefined
    let pasteFallback: number | undefined

    const targets = (m: BrowserModel): ListItem[] => {
      if (m.selectedItems.length) return [...m.selectedItems]
      const focused = m.selection.focus
        ? m.byKey.get(m.selection.focus)
        : undefined
      return focused ? [focused] : []
    }
    const single = (m: BrowserModel): ListItem | undefined => {
      if (m.selectedItems.length === 1) return m.selectedItems[0]
      if (m.selectedItems.length > 1) return undefined
      return m.selection.focus ? m.byKey.get(m.selection.focus) : undefined
    }
    const reveal = (
      m: BrowserModel,
      target: string,
      select: (state: SelectionState) => SelectionState
    ) => {
      m.setSelection(select)
      m.navRef.current?.scrollToKey(target)
      focusItem(m.containerRef.current, target)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      const m = model.current
      if (
        event.defaultPrevented ||
        event.isComposing ||
        isEditable(event.target) ||
        !inScope(m.containerRef.current)
      ) {
        return
      }
      const meta = event.metaKey || event.ctrlKey
      const key = event.key
      const lower = key.toLowerCase()

      // Enclosing folder: ⌘↑ / Alt+↑
      if (key === "ArrowUp" && (meta || event.altKey)) {
        event.preventDefault()
        if (m.folder)
          goToFolder({ folder: parentKey(m.folder), reveal: m.folder })
        return
      }
      // Open: ⌘↓
      if (key === "ArrowDown" && meta) {
        const item = single(m)
        if (item) {
          event.preventDefault()
          openItem(item, { siblings: m.items })
        }
        return
      }

      const nav = NAV_KEYS[key]
      if (nav && !event.altKey) {
        const handle = m.navRef.current
        const target = navigateGrid(
          handle?.layout ?? [],
          m.selection.focus,
          nav,
          handle?.pageRows ?? 5
        )
        if (!target) return
        event.preventDefault()
        reveal(m, target, (state) =>
          moveTo(
            state,
            target,
            { range: event.shiftKey, focusOnly: meta && !event.shiftKey },
            m.order
          )
        )
        return
      }

      if (key === "Enter" && !meta) {
        const item = single(m)
        if (!item) return
        event.preventDefault()
        openItem(item, { siblings: m.items })
        return
      }

      if (key === " ") {
        const focus = m.selection.focus
        if (!focus) return
        event.preventDefault()
        if (meta) {
          m.setSelection((state) => toggleKey(state, focus))
          return
        }
        const item = m.byKey.get(focus)
        if (!item) return
        if (item.isDir) openInspector(item)
        else
          openPreview({
            item,
            items: m.items.filter((each) => !each.isDir),
            folder: m.folder,
          })
        return
      }

      if (key === "F2") {
        const item = single(m)
        if (!item) return
        event.preventDefault()
        openRenameDialog(item)
        return
      }

      if (key === "Delete" || key === "Backspace") {
        const items = targets(m)
        if (!items.length) return
        event.preventDefault()
        if (event.shiftKey) confirmDeletePermanently(items)
        else void trashItems(items)
        return
      }

      if (meta && lower === "a") {
        event.preventDefault()
        m.setSelection((state) => selectAll(state, m.order))
        return
      }

      if (key === "Escape") {
        if (m.selection.selected.size === 0) return
        event.preventDefault()
        m.setSelection(clearSelection)
        return
      }

      if (meta && lower === "i") {
        event.preventDefault()
        const inspector = useInspector.getState()
        if (inspector.docked) inspector.setOpen(!inspector.open)
        else if (single(m)) openInspector(single(m)!)
        return
      }

      if (meta && event.shiftKey && lower === "n") {
        event.preventDefault()
        openNewFolderDialog(m.folder)
        return
      }

      // ⌘C / ⌘X: the copy/cut events fill the system clipboard; this keeps an in-app copy and confirms.
      if (
        meta &&
        !event.shiftKey &&
        (lower === "c" || lower === "x") &&
        !window.getSelection()?.toString()
      ) {
        const items = targets(m)
        if (!items.length) return
        setInAppClipboard(lower === "x" ? "cut" : "copy", items)
        return
      }

      // ⌘V without a paste event (some browsers skip it outside editable fields): paste the in-app copy.
      if (meta && lower === "v") {
        window.clearTimeout(pasteFallback)
        pasteFallback = window.setTimeout(() => {
          const clip = useFileClipboard.getState()
          if (!clip.op || !clip.keys.length) return
          void pasteInto(
            model.current.folder,
            clip.op,
            clip.keys,
            clip.directories
          )
          if (clip.op === "cut") clip.clear()
        }, 150)
        return
      }

      // Type-ahead: jump to the first name starting with what was typed.
      if (key.length === 1 && !meta && !event.altKey && key !== " ") {
        buffer += key
        window.clearTimeout(bufferTimer)
        bufferTimer = window.setTimeout(() => (buffer = ""), 900)
        const match = typeAheadMatch(
          m.items,
          buffer,
          m.selection.focus,
          intlLocale(localeRef.current)
        )
        if (match)
          reveal(m, match, (state) => moveTo(state, match, {}, m.order))
      }
    }

    const onPaste = () => window.clearTimeout(pasteFallback)

    window.addEventListener("keydown", onKeyDown)
    document.addEventListener("paste", onPaste, true)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      document.removeEventListener("paste", onPaste, true)
      window.clearTimeout(bufferTimer)
      window.clearTimeout(pasteFallback)
    }
  }, [model, localeRef])
}

/* ---------------------------------------------------------------------------------------------- */
/* System clipboard: copy/cut put our keys on it; paste brings back keys, files or screenshots.    */

export function useClipboardEvents(model: React.RefObject<BrowserModel>) {
  React.useEffect(() => {
    const onCopyOrCut = (event: ClipboardEvent) => {
      const m = model.current
      if (
        isEditable(event.target) ||
        !inScope(m.containerRef.current) ||
        window.getSelection()?.toString()
      )
        return
      const focused = m.selection.focus
        ? m.byKey.get(m.selection.focus)
        : undefined
      const items = m.selectedItems.length
        ? m.selectedItems
        : focused
          ? [focused]
          : []
      if (!items.length || !event.clipboardData) return
      event.preventDefault()
      const payload = clipboardPayload(
        event.type === "cut" ? "cut" : "copy",
        items,
        appOrigin()
      )
      event.clipboardData.setData(CLIPBOARD_MIME, JSON.stringify(payload))
      event.clipboardData.setData("text/plain", clipboardText(payload.keys))
    }

    const onPaste = (event: ClipboardEvent) => {
      const m = model.current
      if (isEditable(event.target) || !inScope(m.containerRef.current)) return
      const data = event.clipboardData
      if (!data) return

      const files = Array.from(data.files ?? [])
      if (files.length) {
        event.preventDefault()
        enqueueUpload({
          folder: m.folder,
          files: namePastedFiles(files, translate("files.pastedImageName")),
        })
        return
      }

      const clip = useFileClipboard.getState()
      const payload = resolvePaste(data, clip, appOrigin())
      if (!payload) return
      event.preventDefault()
      void pasteInto(m.folder, payload.op, payload.keys, payload.directories)
      if (payload.op === "cut") clip.clear()
    }

    document.addEventListener("copy", onCopyOrCut)
    document.addEventListener("cut", onCopyOrCut)
    document.addEventListener("paste", onPaste)
    return () => {
      document.removeEventListener("copy", onCopyOrCut)
      document.removeEventListener("cut", onCopyOrCut)
      document.removeEventListener("paste", onPaste)
    }
  }, [model])
}

/* ---------------------------------------------------------------------------------------------- */
/* Marquee (rubber-band) selection                                                                 */

export interface MarqueeRect {
  x: number
  y: number
  width: number
  height: number
}

const EDGE = 48

function intersects(a: MarqueeRect, b: MarqueeRect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  )
}

export function useMarquee(
  model: React.RefObject<BrowserModel>,
  scroller: HTMLElement | null,
  enabled: boolean
): {
  rect: MarqueeRect | null
  onPointerDown: (event: React.PointerEvent<HTMLElement>) => void
} {
  const [rect, setRect] = React.useState<MarqueeRect | null>(null)
  const session = React.useRef<{
    start: { x: number; y: number }
    pointer: { x: number; y: number }
    base: ReadonlySet<string>
    additive: boolean
    active: boolean
    cache: Map<string, MarqueeRect>
    frame: number
  } | null>(null)

  const update = React.useCallback(() => {
    const s = session.current
    const container = model.current.containerRef.current
    if (!s || !container) return
    const bounds = container.getBoundingClientRect()
    const current = {
      x: Math.max(0, Math.min(bounds.width, s.pointer.x - bounds.left)),
      y: Math.max(0, Math.min(bounds.height, s.pointer.y - bounds.top)),
    }
    const next: MarqueeRect = {
      x: Math.min(s.start.x, current.x),
      y: Math.min(s.start.y, current.y),
      width: Math.abs(current.x - s.start.x),
      height: Math.abs(current.y - s.start.y),
    }
    if (!s.active && next.width < 4 && next.height < 4) return
    s.active = true
    setRect(next)
    // Remember every tile seen during the drag: virtualised rows unmount as they scroll away.
    for (const element of container.querySelectorAll<HTMLElement>(
      "[data-key]"
    )) {
      const box = element.getBoundingClientRect()
      s.cache.set(element.dataset.key!, {
        x: box.left - bounds.left,
        y: box.top - bounds.top,
        width: box.width,
        height: box.height,
      })
    }
    const hits: string[] = []
    for (const [key, box] of s.cache) if (intersects(next, box)) hits.push(key)
    const order = model.current.order
    hits.sort((a, b) => order.indexOf(a) - order.indexOf(b))
    const selected = marqueeSelection(s.base, hits, s.additive)
    model.current.setSelection((state) => ({
      selected,
      anchor: hits[0] ?? state.anchor,
      focus: hits[hits.length - 1] ?? state.focus,
    }))
  }, [model])

  React.useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const s = session.current
      if (!s) return
      s.pointer = { x: event.clientX, y: event.clientY }
      update()
    }
    const onUp = () => {
      const s = session.current
      if (!s) return
      cancelAnimationFrame(s.frame)
      session.current = null
      setRect(null)
      if (!s.active && !s.additive) model.current.setSelection(clearSelection)
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    window.addEventListener("pointercancel", onUp)
    return () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
      window.removeEventListener("pointercancel", onUp)
    }
  }, [model, update])

  const onPointerDown = React.useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (!enabled || event.button !== 0 || event.pointerType === "touch")
        return
      const target = event.target as HTMLElement
      if (
        target.closest(
          "[data-key],button,a,input,textarea,[role='menu'],[role='dialog'],[data-no-marquee]"
        )
      )
        return
      const container = model.current.containerRef.current
      if (!container) return
      event.preventDefault()
      const bounds = container.getBoundingClientRect()
      const additive = event.shiftKey || event.metaKey || event.ctrlKey
      session.current = {
        start: {
          x: event.clientX - bounds.left,
          y: event.clientY - bounds.top,
        },
        pointer: { x: event.clientX, y: event.clientY },
        base: additive ? new Set(model.current.selection.selected) : new Set(),
        additive,
        active: false,
        cache: new Map(),
        frame: 0,
      }
      // Auto-scroll while the pointer rests near the scroller's edges.
      const tick = () => {
        const s = session.current
        if (!s) return
        if (s.active && scroller) {
          const box = scroller.getBoundingClientRect()
          const delta =
            s.pointer.y < box.top + EDGE
              ? -Math.ceil((box.top + EDGE - s.pointer.y) / 3)
              : s.pointer.y > box.bottom - EDGE
                ? Math.ceil((s.pointer.y - (box.bottom - EDGE)) / 3)
                : 0
          if (delta) {
            const before = scroller.scrollTop
            scroller.scrollTop += delta
            // The start point is relative to the content, so the rectangle grows with the scroll.
            if (scroller.scrollTop !== before) update()
          }
        }
        s.frame = requestAnimationFrame(tick)
      }
      session.current.frame = requestAnimationFrame(tick)
      // Keep focus on the browser so the keyboard keeps working after a marquee.
      if (!container.contains(document.activeElement))
        (document.getElementById("app-main") ?? container).focus({
          preventScroll: true,
        })
    },
    [enabled, model, scroller, update]
  )

  return { rect, onPointerDown }
}

/* ---------------------------------------------------------------------------------------------- */
/* Files dragged in from the operating system                                                      */

export function useExternalDrop(model: React.RefObject<BrowserModel>): boolean {
  const [active, setActive] = React.useState(false)
  React.useEffect(() => {
    // dragover repeats (≤ 550 ms apart, per spec) while files hover the page; when it stops, the drag left
    // (or ended outside). That survives folder changes mid-drag, unlike enter/leave counting.
    let timer: number | undefined
    const external = (event: DragEvent) =>
      !useDragState.getState().items && isExternalFileDrag(event.dataTransfer)
    const reset = () => {
      window.clearTimeout(timer)
      setActive(false)
    }
    const keepAlive = (event: DragEvent) => {
      if (!external(event)) return
      setActive(true)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setActive(false), 900)
    }
    const onOver = (event: DragEvent) => {
      if (!external(event)) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy"
    }
    const onLeave = (event: DragEvent) => {
      // Leaving the window: nothing is under the pointer any more.
      if (
        external(event) &&
        event.relatedTarget === null &&
        (event.clientX <= 0 ||
          event.clientY <= 0 ||
          event.clientX >= window.innerWidth ||
          event.clientY >= window.innerHeight)
      )
        reset()
    }
    // Bubble phase: drop targets (folder cards, crumbs) stop propagation when they take the files.
    const onDrop = (event: DragEvent) => {
      if (!external(event) || !event.dataTransfer) return
      event.preventDefault()
      const collect = snapshotDrop(event.dataTransfer)
      const folder = model.current.folder
      void collect().then((collected) => uploadCollected(folder, collected))
    }
    // Captured: targets stop propagation of their own events.
    window.addEventListener("dragenter", keepAlive, true)
    window.addEventListener("dragover", keepAlive, true)
    window.addEventListener("dragleave", onLeave, true)
    window.addEventListener("dragover", onOver)
    window.addEventListener("drop", reset, true)
    window.addEventListener("drop", onDrop)
    window.addEventListener("dragend", reset)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("dragenter", keepAlive, true)
      window.removeEventListener("dragover", keepAlive, true)
      window.removeEventListener("dragleave", onLeave, true)
      window.removeEventListener("dragover", onOver)
      window.removeEventListener("drop", reset, true)
      window.removeEventListener("drop", onDrop)
      window.removeEventListener("dragend", reset)
    }
  }, [model])
  return active
}
