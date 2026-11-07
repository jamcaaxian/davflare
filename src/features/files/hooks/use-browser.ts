import * as React from "react"
import { toast } from "sonner"
import type { ListItem } from "@shared/api"

import { openPreview } from "@/features/media"
import { enqueueUpload } from "@/features/transfers"
import type { ItemInteraction } from "../components/browser-context"
import type { NavHandle } from "../components/FileGrid"
import { confirmDeletePermanently, openInspector, openNewFolderDialog, openRenameDialog } from "../components/dialogs/store"
import { endItemDrag, startItemDrag, uploadCollected, useDragState } from "../model/drag"
import { isExternalFileDrag, snapshotDrop } from "../model/drop"
import { NAV_KEYS, navigateGrid, typeAheadMatch } from "../model/grid-nav"
import { pastedFileName } from "../model/names"
import { goToFolder, openItem } from "../model/navigation"
import { pasteInto, trashItems } from "../model/operations"
import type { ClipboardOp } from "../model/paste-plan"
import {
  clearSelection,
  clickSelect,
  marqueeSelection,
  moveTo,
  selectAll,
  selectOnly,
  toggleKey,
  type SelectionState,
} from "../model/selection"
import { useFileClipboard, useInspector } from "../model/stores"
import { intlLocale, translate, useLocale } from "@/lib/i18n"
import { parentKey } from "@/lib/paths"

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

const CLIPBOARD_MIME = "application/x-davflare-clipboard"

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || !!target.closest("input, textarea, select, [contenteditable='true']")
}

/** An overlay (dialog, menu, drawer) owns the keyboard while it is open. */
function overlayOpen(): boolean {
  return !!document.querySelector(
    "[data-slot='dialog-content'],[data-slot='alert-dialog-content'],[data-slot='drawer-content'],[data-slot='command-dialog'],[role='menu']"
  )
}

/** Keyboard and clipboard act when the browser (or nothing in particular) has focus. */
function inScope(container: HTMLElement | null): boolean {
  if (overlayOpen()) return false
  const active = document.activeElement
  if (!active || active === document.body || active.id === "app-main") return true
  return !!container?.contains(active)
}

function focusItem(container: HTMLElement | null, key: string) {
  // Two frames: the virtualiser mounts the row after scrolling to it.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      container?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true })
    })
  )
}

function finePointer(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(pointer: fine)").matches === true
}

/* ---------------------------------------------------------------------------------------------- */
/* Pointer interaction on items                                                                    */

export function useItemInteractions(
  model: React.RefObject<BrowserModel>,
  {
    pointerType,
    selecting,
    setSelecting,
  }: {
    pointerType: React.RefObject<string>
    selecting: React.RefObject<boolean>
    setSelecting: (value: boolean) => void
  }
): ItemInteraction {
  return React.useMemo<ItemInteraction>(
    () => ({
      onClick(item, event) {
        const m = model.current
        if (pointerType.current === "touch") {
          if (selecting.current) m.setSelection((state) => toggleKey(state, item.key))
          else openItem(item, { siblings: m.items, origin: event.currentTarget })
          return
        }
        m.setSelection((state) =>
          clickSelect(state, item.key, { toggle: event.metaKey || event.ctrlKey, range: event.shiftKey }, m.order)
        )
      },
      onDoubleClick(item, event) {
        if (pointerType.current === "touch" || event.metaKey || event.ctrlKey || event.shiftKey) return
        openItem(item, { siblings: model.current.items, origin: event.currentTarget })
      },
      onToggle(item) {
        model.current.setSelection((state) => toggleKey(state, item.key))
        if (pointerType.current === "touch") setSelecting(true)
      },
      onFocus(item) {
        model.current.setSelection((state) => (state.focus === item.key ? state : { ...state, focus: item.key }))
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
        const items = m.selection.selected.has(item.key) ? m.selectedItems : [item]
        return { folder: m.folder, items, surface: "context" }
      },
      prepareMenu(item) {
        const m = model.current
        if (!m.selection.selected.has(item.key)) m.setSelection((state) => selectOnly(state, item.key))
      },
      canDrag: finePointer(),
    }),
    [model, pointerType, selecting, setSelecting]
  )
}

/* ---------------------------------------------------------------------------------------------- */
/* Keyboard                                                                                        */

export function useBrowserKeyboard(model: React.RefObject<BrowserModel>) {
  const locale = useLocale()
  const localeRef = useLatest(locale)

  React.useEffect(() => {
    let buffer = ""
    let bufferTimer: number | undefined
    let pasteFallback: number | undefined

    const targets = (m: BrowserModel): ListItem[] => {
      if (m.selectedItems.length) return [...m.selectedItems]
      const focused = m.selection.focus ? m.byKey.get(m.selection.focus) : undefined
      return focused ? [focused] : []
    }
    const single = (m: BrowserModel): ListItem | undefined => {
      if (m.selectedItems.length === 1) return m.selectedItems[0]
      return m.selection.focus ? m.byKey.get(m.selection.focus) : undefined
    }

    const onKeyDown = (event: KeyboardEvent) => {
      const m = model.current
      if (event.defaultPrevented || event.isComposing || isEditable(event.target) || !inScope(m.containerRef.current)) {
        return
      }
      const meta = event.metaKey || event.ctrlKey
      const key = event.key

      // Enclosing folder: ⌘↑ / Alt+↑
      if (key === "ArrowUp" && (meta || event.altKey)) {
        event.preventDefault()
        if (m.folder) goToFolder({ folder: parentKey(m.folder), reveal: m.folder })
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
        const target = navigateGrid(handle?.layout ?? [], m.selection.focus, nav, handle?.pageRows ?? 5)
        if (!target) return
        event.preventDefault()
        m.setSelection((state) => moveTo(state, target, { range: event.shiftKey, focusOnly: meta && !event.shiftKey }, m.order))
        handle?.scrollToKey(target)
        focusItem(m.containerRef.current, target)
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
        else openPreview({ item, items: m.items.filter((each) => !each.isDir), folder: m.folder })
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

      if (meta && key.toLowerCase() === "a") {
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

      if ((meta && key.toLowerCase() === "i") || (key === "i" && !meta && !event.altKey && !event.shiftKey && buffer === "")) {
        event.preventDefault()
        const inspector = useInspector.getState()
        if (inspector.docked) inspector.setOpen(!inspector.open)
        else if (single(m)) openInspector(single(m)!)
        return
      }

      if (meta && event.shiftKey && key.toLowerCase() === "n") {
        event.preventDefault()
        openNewFolderDialog(m.folder)
        return
      }

      // ⌘C / ⌘X: the copy/cut events fill the system clipboard; this keeps an in-app copy and confirms.
      if (meta && (key.toLowerCase() === "c" || key.toLowerCase() === "x") && !window.getSelection()?.toString()) {
        const items = targets(m)
        if (!items.length) return
        const op: ClipboardOp = key.toLowerCase() === "x" ? "cut" : "copy"
        useFileClipboard.getState().set(
          op,
          items.map((item) => item.key),
          items.filter((item) => item.isDir).map((item) => item.key)
        )
        toast(translate(op === "cut" ? "files.clipboardCut" : "files.clipboardCopied", { count: items.length }), {
          id: "files-clipboard",
        })
        return
      }

      // ⌘V without a paste event (some browsers skip it outside editable fields): paste the in-app copy.
      if (meta && key.toLowerCase() === "v") {
        window.clearTimeout(pasteFallback)
        pasteFallback = window.setTimeout(() => {
          const clip = useFileClipboard.getState()
          if (!clip.op || !clip.keys.length) return
          void pasteInto(model.current.folder, clip.op, clip.keys, clip.directories)
          if (clip.op === "cut") clip.clear()
        }, 150)
        return
      }

      // Type-ahead: jump to the first name starting with what was typed.
      if (key.length === 1 && !meta && !event.altKey && key !== " ") {
        buffer += key
        window.clearTimeout(bufferTimer)
        bufferTimer = window.setTimeout(() => (buffer = ""), 900)
        const match = typeAheadMatch(m.items, buffer, m.selection.focus, intlLocale(localeRef.current))
        if (match) {
          m.setSelection((state) => moveTo(state, match, {}, m.order))
          m.navRef.current?.scrollToKey(match)
          focusItem(m.containerRef.current, match)
        }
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

interface ClipboardPayload {
  op: ClipboardOp
  keys: string[]
  directories: string[]
  origin: string
}

export function useClipboardEvents(model: React.RefObject<BrowserModel>) {
  React.useEffect(() => {
    const onCopyOrCut = (event: ClipboardEvent) => {
      const m = model.current
      if (isEditable(event.target) || !inScope(m.containerRef.current) || window.getSelection()?.toString()) return
      const items = m.selectedItems.length
        ? m.selectedItems
        : m.selection.focus && m.byKey.get(m.selection.focus)
          ? [m.byKey.get(m.selection.focus)!]
          : []
      if (!items.length || !event.clipboardData) return
      event.preventDefault()
      const payload: ClipboardPayload = {
        op: event.type === "cut" ? "cut" : "copy",
        keys: items.map((item) => item.key),
        directories: items.filter((item) => item.isDir).map((item) => item.key),
        origin: window.location.origin,
      }
      event.clipboardData.setData(CLIPBOARD_MIME, JSON.stringify(payload))
      event.clipboardData.setData("text/plain", payload.keys.map((key) => `/${key}`).join("\n"))
    }

    const onPaste = (event: ClipboardEvent) => {
      const m = model.current
      if (isEditable(event.target) || !inScope(m.containerRef.current)) return
      const data = event.clipboardData
      if (!data) return

      const files = Array.from(data.files ?? [])
      if (files.length) {
        event.preventDefault()
        const named = files.map((file) =>
          /^image\.\w+$/i.test(file.name) || !file.name
            ? new File([file], pastedFileName(translate("files.pastedImageName"), file.type), { type: file.type })
            : file
        )
        enqueueUpload({ folder: m.folder, files: named })
        return
      }

      const clip = useFileClipboard.getState()
      let payload: ClipboardPayload | null = null
      try {
        const raw = data.getData(CLIPBOARD_MIME)
        if (raw) payload = JSON.parse(raw) as ClipboardPayload
      } catch {
        payload = null
      }
      if (payload && payload.origin !== window.location.origin) payload = null
      if (!payload && clip.op) {
        // Browsers that drop custom types still carry our text; only then trust the in-app copy.
        const text = data.getData("text/plain")
        const ours = clip.keys.map((key) => `/${key}`).join("\n")
        if (!text || text === ours) payload = { op: clip.op, keys: [...clip.keys], directories: [...clip.directories], origin: "" }
      }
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
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}

export function useMarquee(
  model: React.RefObject<BrowserModel>,
  scroller: HTMLElement | null,
  enabled: boolean
): { rect: MarqueeRect | null; onPointerDown: (event: React.PointerEvent<HTMLElement>) => void } {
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
    const current = { x: s.pointer.x - bounds.left, y: s.pointer.y - bounds.top }
    const next: MarqueeRect = {
      x: Math.min(s.start.x, current.x),
      y: Math.min(s.start.y, current.y),
      width: Math.abs(current.x - s.start.x),
      height: Math.abs(current.y - s.start.y),
    }
    if (!s.active && next.width < 4 && next.height < 4) return
    s.active = true
    setRect(next)
    for (const element of container.querySelectorAll<HTMLElement>("[data-key]")) {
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
    const selected = marqueeSelection(s.base, hits, s.additive)
    model.current.setSelection((state) => ({ ...state, selected, anchor: hits[0] ?? state.anchor }))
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
      if (!enabled || event.button !== 0 || event.pointerType === "touch") return
      const target = event.target as HTMLElement
      if (target.closest("[data-key],button,a,input,textarea,[role='menu'],[role='dialog'],[data-no-marquee]")) return
      const container = model.current.containerRef.current
      if (!container) return
      const bounds = container.getBoundingClientRect()
      const additive = event.shiftKey || event.metaKey || event.ctrlKey
      session.current = {
        start: { x: event.clientX - bounds.left, y: event.clientY - bounds.top },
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
            scroller.scrollTop += delta
            update()
          }
        }
        s.frame = requestAnimationFrame(tick)
      }
      session.current.frame = requestAnimationFrame(tick)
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
    let depth = 0
    const external = (event: DragEvent) => !useDragState.getState().items && isExternalFileDrag(event.dataTransfer)
    const onEnter = (event: DragEvent) => {
      if (!external(event)) return
      depth += 1
      setActive(true)
    }
    const onLeave = (event: DragEvent) => {
      if (!external(event)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setActive(false)
    }
    const onOver = (event: DragEvent) => {
      if (!external(event)) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy"
    }
    const onDrop = (event: DragEvent) => {
      depth = 0
      setActive(false)
      if (!external(event) || !event.dataTransfer) return
      event.preventDefault()
      const collect = snapshotDrop(event.dataTransfer)
      const folder = model.current.folder
      void collect().then((collected) => uploadCollected(folder, collected))
    }
    const onEnd = () => {
      depth = 0
      setActive(false)
    }
    window.addEventListener("dragenter", onEnter)
    window.addEventListener("dragleave", onLeave)
    window.addEventListener("dragover", onOver)
    window.addEventListener("drop", onDrop)
    window.addEventListener("dragend", onEnd)
    return () => {
      window.removeEventListener("dragenter", onEnter)
      window.removeEventListener("dragleave", onLeave)
      window.removeEventListener("dragover", onOver)
      window.removeEventListener("drop", onDrop)
      window.removeEventListener("dragend", onEnd)
    }
  }, [model])
  return active
}
