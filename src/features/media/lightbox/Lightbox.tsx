import * as React from "react"
import { createPortal } from "react-dom"
import { useQueryClient, type InfiniteData } from "@tanstack/react-query"
import { useRouterState } from "@tanstack/react-router"
import { animate } from "motion"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import type { ListItem, ListResponse } from "@shared/api"
import { parentKey } from "@shared/paths"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { useIsMobile } from "@/hooks/use-mobile"
import { useElementSize } from "@/hooks/use-element-size"
import { goToFolder, trashItems } from "@/features/files"
import { openShareDialog } from "@/features/shares"
import { downloadFile } from "@/features/transfers"
import { getApiConfig } from "@/lib/api"
import { useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { aspectOf } from "../components/PhotoGrid"
import { useMediaQuery } from "../lib/hooks"
import { previewKind } from "../lib/kinds"
import { AudioSlide } from "./AudioSlide"
import { BottomToolbar, NavArrows, TopBar, type ChromeActions } from "./Chrome"
import { OtherSlide, PdfSlide } from "./DocumentSlides"
import { Filmstrip } from "./Filmstrip"
import {
  coverImageRect,
  fitImageRect,
  frameStyle,
  interpolateFrame,
  intersect,
  isOnScreen,
  toRect,
  type FlightFrame,
} from "./flight"
import { ImageSlide } from "./ImageSlide"
import { InfoPanel } from "./InfoPanel"
import { imageSources } from "./sources"
import { TextSlide } from "./TextSlide"
import type {
  ChromeInsets,
  SlideEvents,
  SlideHandle,
  SlideProps,
} from "./types"
import { VideoSlide } from "./VideoSlide"

export interface LightboxRequest {
  item: ListItem
  items?: readonly ListItem[]
  folder: string
  origin?: HTMLElement | null
}

export interface LightboxProps {
  request: LightboxRequest
  /** False once something asked the viewer to close; it then animates out and calls `onExited`. */
  open: boolean
  /** Ask the host to close (the host flips `open`). */
  onClose: () => void
  onExited: () => void
}

/** Space between slides while swiping. */
const GAP = 28
const IDLE_MS = 2600
const HISTORY_MARK = "davflareLightbox"
const SPRING = { type: "spring", stiffness: 420, damping: 42, mass: 1 } as const
const FLIGHT_SPRING = {
  type: "spring",
  stiffness: 380,
  damping: 36,
  mass: 1,
} as const

/** Remembered for the session, like a viewer preference. */
let infoRemembered = false
let historySeq = 0

type Phase = "entering" | "open" | "leaving"

interface Flight {
  src: string
  from: FlightFrame
  to: FlightFrame
  /** Size of the element (the image at its largest end of the flight). */
  base: { width: number; height: number }
}

function slideFor(
  kind: ReturnType<typeof previewKind>
): React.ComponentType<SlideProps> {
  switch (kind) {
    case "image":
      return ImageSlide
    case "video":
      return VideoSlide
    case "audio":
      return AudioSlide
    case "pdf":
      return PdfSlide
    case "markdown":
    case "text":
      return TextSlide
    default:
      return OtherSlide
  }
}

/** Kinds shown edge to edge on black, with auto-hiding chrome and gestures. */
function isImmersive(item: ListItem | undefined): boolean {
  const kind = item ? previewKind(item) : "other"
  return kind === "image" || kind === "video"
}

/** The picture a tile shows for `key` (outside the viewer), with its corner radius. */
function findOrigin(
  key: string,
  root: HTMLElement | null,
  hint?: HTMLElement | null
): {
  element: HTMLElement
  image: HTMLImageElement | null
  radius: number
} | null {
  let host: HTMLElement | null = hint && hint.isConnected ? hint : null
  if (!host) {
    for (const candidate of document.querySelectorAll<HTMLElement>(
      `[data-key="${CSS.escape(key)}"]`
    )) {
      if (!root?.contains(candidate)) {
        host = candidate
        break
      }
    }
  }
  if (!host) return null
  const image =
    [...host.querySelectorAll<HTMLImageElement>("img:not([aria-hidden])")].find(
      (img) => img.complete && img.naturalWidth > 0
    ) ?? (host instanceof HTMLImageElement ? host : null)
  let radius = 0
  for (
    let node: HTMLElement | null = image ?? host;
    node && node !== host.parentElement;
    node = node.parentElement
  ) {
    radius = Math.max(
      radius,
      parseFloat(getComputedStyle(node).borderTopLeftRadius) || 0
    )
  }
  return { element: host, image, radius }
}

/** Popups that may take focus from the viewer: menus, dialogs on top of it, toasts. */
function inOverlay(element: Element, root: HTMLElement): boolean {
  const overlay = element.closest(
    "[role=dialog], [role=alertdialog], [role=menu], [role=listbox], [data-sonner-toaster]"
  )
  return overlay !== null && overlay !== root
}

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      !!target.closest("input, textarea, select, [contenteditable='true']"))
  )
}

export default function Lightbox({
  request,
  open,
  onClose,
  onExited,
}: LightboxProps) {
  const t = useT()
  const reducedMotion = useReducedMotion() ?? false
  const compact = useIsMobile()
  const hoverDevice = useMediaQuery("(hover: hover) and (pointer: fine)")
  const queryClient = useQueryClient()

  const [list, setList] = React.useState(() => {
    const items = [...(request.items?.length ? request.items : [request.item])]
    let index = items.findIndex((item) => item.key === request.item.key)
    if (index < 0) {
      items.unshift(request.item)
      index = 0
    }
    return { items, index }
  })
  const { items, index } = list
  const item = items[Math.min(index, items.length - 1)]!
  const [phase, setPhase] = React.useState<Phase>("entering")
  const [infoOpen, setInfoOpen] = React.useState(infoRemembered)
  const [flight, setFlight] = React.useState<Flight | null>(null)
  const [chromeShown, setChromeShown] = React.useState(true)
  const [zoomed, setZoomed] = React.useState(false)
  const [dragging, setDragging] = React.useState(false)
  const [menuOpen, setMenuOpen] = React.useState(false)
  const [pendingLeave, setPendingLeave] = React.useState<(() => void) | null>(
    null
  )

  const rootRef = React.useRef<HTMLDivElement>(null)
  const backdropRef = React.useRef<HTMLDivElement>(null)
  const stageRef = React.useRef<HTMLDivElement | null>(null)
  const trackRef = React.useRef<HTMLDivElement>(null)
  const flightRef = React.useRef<HTMLDivElement>(null)
  const hudRef = React.useRef<HTMLDivElement>(null)
  const handle = React.useRef<SlideHandle | null>(null)
  const [stageSizeRef, stage] = useElementSize<HTMLDivElement>()
  const [topRef, topSize] = useElementSize<HTMLDivElement>()
  const [bottomRef, bottomSize] = useElementSize<HTMLDivElement>()
  const setStage = React.useCallback(
    (node: HTMLDivElement | null) => {
      stageRef.current = node
      stageSizeRef(node)
    },
    [stageSizeRef]
  )

  const latest = React.useRef({ list, phase, stage, reducedMotion })
  React.useLayoutEffect(() => {
    latest.current = { list, phase, stage, reducedMotion }
  })

  /* —— Track (prev | current | next) ——————————————————————————————————————————————— */

  const offset = React.useRef(0)
  const trackAnimation = React.useRef<{
    stop: () => void
    finish: () => void
  } | null>(null)

  const applyTrack = React.useCallback(() => {
    const track = trackRef.current
    if (track)
      track.style.transform = offset.current
        ? `translate3d(${offset.current}px, 0, 0)`
        : ""
  }, [])

  const animateTrack = React.useCallback(
    (to: number, done?: () => void) => {
      trackAnimation.current?.stop()
      trackAnimation.current = null
      if (latest.current.reducedMotion || offset.current === to) {
        offset.current = to
        applyTrack()
        done?.()
        return
      }
      let finished = false
      const finish = () => {
        if (finished) return
        finished = true
        controls.stop()
        offset.current = to
        applyTrack()
        trackAnimation.current = null
        done?.()
      }
      const controls = animate(offset.current, to, {
        ...SPRING,
        restDelta: 0.5,
        onUpdate: (value) => {
          offset.current = value
          applyTrack()
        },
        onComplete: finish,
      })
      trackAnimation.current = { stop: () => controls.stop(), finish }
    },
    [applyTrack]
  )

  /**
   * Makes `next` the current slide at once (title, filmstrip and keys follow immediately) and
   * re-bases the track so nothing jumps: `from` is where the new slide sits now, relative to the
   * centre; it then settles to 0.
   */
  const pendingOffset = React.useRef<number | null>(null)
  const commitIndex = React.useCallback((next: number, from: number) => {
    pendingOffset.current = from
    setList((current) =>
      current.index === next ? current : { ...current, index: next }
    )
    setZoomed(false)
  }, [])

  React.useLayoutEffect(() => {
    const from = pendingOffset.current
    if (from === null) return
    pendingOffset.current = null
    offset.current = from
    applyTrack()
    animateTrack(0)
  }, [index, applyTrack, animateTrack])

  /** Runs `proceed` now, or after the user agrees to drop unsaved edits. */
  const guard = React.useCallback((proceed: () => void) => {
    if (handle.current?.isDirty?.()) setPendingLeave(() => proceed)
    else proceed()
  }, [])

  const navigate = React.useCallback(
    (direction: -1 | 1) => {
      trackAnimation.current?.stop()
      const { list: now, stage: size } = latest.current
      const next = now.index + direction
      if (next < 0 || next >= now.items.length) {
        animateTrack(0)
        return
      }
      guard(() =>
        commitIndex(next, offset.current + direction * (size.width + GAP))
      )
    },
    [animateTrack, commitIndex, guard]
  )

  const jumpTo = React.useCallback(
    (next: number) => {
      const { list: now } = latest.current
      if (next === now.index || next < 0 || next >= now.items.length) return
      if (Math.abs(next - now.index) === 1) {
        navigate(next > now.index ? 1 : -1)
        return
      }
      guard(() => {
        trackAnimation.current?.stop()
        commitIndex(next, 0)
      })
    },
    [commitIndex, guard, navigate]
  )

  /* —— Open / close ————————————————————————————————————————————————————————————————— */

  const historyId = React.useRef<number | null>(null)
  const exitStarted = React.useRef(false)
  const onCloseRef = React.useRef(onClose)
  const onExitedRef = React.useRef(onExited)
  React.useLayoutEffect(() => {
    onCloseRef.current = onClose
    onExitedRef.current = onExited
  })

  const close = React.useCallback(() => {
    guard(() => {
      const id = historyId.current
      // Our history entry is on top: going back closes (and keeps Back/Forward truthful).
      if (id !== null && window.history.state?.[HISTORY_MARK] === id)
        window.history.back()
      else onCloseRef.current()
    })
  }, [guard])

  // A history entry per viewer, so the phone's Back gesture closes it instead of leaving the page.
  React.useEffect(() => {
    if (historyId.current === null) {
      historyId.current = ++historySeq
      window.history.pushState(
        { ...(window.history.state ?? {}), [HISTORY_MARK]: historyId.current },
        ""
      )
    }
    const onPop = () => {
      if (window.history.state?.[HISTORY_MARK] !== historyId.current)
        onCloseRef.current()
    }
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [])

  // Going to another page (a link, the palette) closes the viewer; search changes on the same page
  // (the browser dropping `?preview=` after opening us) do not.
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })
  const openedAt = React.useRef(pathname)
  React.useEffect(() => {
    if (pathname !== openedAt.current) onCloseRef.current()
  }, [pathname])

  const runFlight = React.useCallback(
    (spec: Flight, onFrame: (t: number) => void, done: () => void) => {
      setFlight(spec)
      const node = () => flightRef.current
      const paint = (p: number) => {
        const el = node()
        if (!el) return
        const style = frameStyle(
          interpolateFrame(spec.from, spec.to, p),
          spec.base
        )
        el.style.transform = style.transform
        el.style.clipPath = style.clipPath
        onFrame(Math.min(1, Math.max(0, p)))
      }
      const controls = animate(0, 1, {
        ...FLIGHT_SPRING,
        restDelta: 0.001,
        onUpdate: paint,
        onComplete: done,
      })
      return () => controls.stop()
    },
    []
  )

  // Enter: fly from the tile that was clicked, or fade in.
  React.useLayoutEffect(() => {
    const stageNode = stageRef.current
    const backdrop = backdropRef.current
    if (!stageNode || !backdrop) return
    const stageRect = toRect(stageNode.getBoundingClientRect())
    const first = latest.current.list.items[latest.current.list.index]!
    const origin = isImmersive(first)
      ? findOrigin(first.key, rootRef.current, request.origin)
      : null
    const thumbnail = first.etag ? imageSources(first).grid : null
    const src = origin?.image?.currentSrc || null
    let restore: (() => void) | null = null
    let stop: (() => void) | null = null

    if (!reducedMotion && origin?.image && src && thumbnail) {
      const tile = toRect(origin.image.getBoundingClientRect())
      const aspect = aspectOf(first)
      const target = fitImageRect(stageRect, aspect)
      const picture = origin.image
      const hidden = picture.style.visibility
      picture.style.visibility = "hidden"
      restore = () => {
        picture.style.visibility = hidden
      }
      backdrop.style.opacity = "0"
      stop = runFlight(
        {
          src,
          from: {
            image: coverImageRect(tile, aspect),
            clip: tile,
            radius: origin.radius,
          },
          to: { image: target, clip: target, radius: 0 },
          base: { width: target.width, height: target.height },
        },
        (p) => {
          backdrop.style.opacity = String(p)
        },
        () => {
          backdrop.style.opacity = ""
          restore?.()
          restore = null
          setFlight(null)
          setPhase("open")
        }
      )
    } else {
      const controls = animate(
        stageNode,
        reducedMotion
          ? { opacity: [0, 1] }
          : { opacity: [0, 1], scale: [0.97, 1] },
        { duration: reducedMotion ? 0.12 : 0.24, ease: [0.23, 1, 0.32, 1] }
      )
      const fade = animate(
        backdrop,
        { opacity: [0, 1] },
        { duration: reducedMotion ? 0.12 : 0.2 }
      )
      void controls.finished.then(() =>
        setPhase((current) => (current === "entering" ? "open" : current))
      )
      stop = () => {
        controls.stop()
        fade.stop()
      }
    }
    return () => {
      stop?.()
      restore?.()
      backdrop.style.opacity = ""
      stageNode.style.opacity = ""
      stageNode.style.transform = ""
    }
    // Mount only: later items fly back from wherever the viewer is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Exit: fly back into the current item's tile when it is on screen, else fade out.
  React.useEffect(() => {
    if (open || exitStarted.current) return
    exitStarted.current = true
    setPhase("leaving")
    trackAnimation.current?.finish()
    const backdrop = backdropRef.current
    const stageNode = stageRef.current
    const finish = () => {
      const id = historyId.current
      if (id !== null && window.history.state?.[HISTORY_MARK] === id)
        window.history.back()
      onExitedRef.current()
    }
    if (!backdrop || !stageNode) return finish()
    const current = latest.current.list.items[latest.current.list.index]
    const picture =
      current && isImmersive(current) ? handle.current?.flight?.() : null
    let origin =
      current && picture ? findOrigin(current.key, rootRef.current) : null
    if (origin) {
      const box = origin.element.getBoundingClientRect()
      if (
        !isOnScreen(toRect(box), {
          width: window.innerWidth,
          height: window.innerHeight,
        })
      ) {
        origin.element.scrollIntoView({ block: "nearest" })
        const again = toRect(origin.element.getBoundingClientRect())
        if (
          !isOnScreen(again, {
            width: window.innerWidth,
            height: window.innerHeight,
          })
        )
          origin = null
      }
    }
    const tileImage = origin?.image
    if (!latest.current.reducedMotion && picture && origin && tileImage) {
      const tile = toRect(tileImage.getBoundingClientRect())
      const imageRect = toRect(picture.rect)
      const stageRect = toRect(stageNode.getBoundingClientRect())
      const element = tileImage
      const hidden = element.style.visibility
      element.style.visibility = "hidden"
      const startOpacity = Number(getComputedStyle(backdrop).opacity) || 1
      runFlight(
        {
          src: picture.src,
          from: {
            image: imageRect,
            clip: intersect(imageRect, stageRect) ?? imageRect,
            radius: 0,
          },
          to: {
            image: coverImageRect(tile, picture.aspect),
            clip: tile,
            radius: origin.radius,
          },
          // A zoomed photo can be many screens large: size the element at fit, scale it up instead.
          base: fitImageRect(stageRect, picture.aspect),
        },
        (p) => {
          backdrop.style.opacity = String(startOpacity * (1 - p))
        },
        () => {
          element.style.visibility = hidden
          finish()
        }
      )
      return
    }
    const reduce = latest.current.reducedMotion
    void animate(
      rootRef.current!,
      { opacity: [1, 0] },
      { duration: reduce ? 0.1 : 0.18, ease: "easeOut" }
    ).finished.then(finish)
    if (!reduce)
      animate(
        stageNode,
        { scale: [1, 0.96] },
        { duration: 0.18, ease: "easeOut" }
      )
  }, [open, runFlight])

  /* —— Keep the list true to the folder (renamed, moved, trashed) ———————————————————————— */

  React.useEffect(
    () =>
      queryClient.getQueryCache().subscribe((event) => {
        if (event.type !== "updated" || event.action.type !== "success") return
        const [scope, folder] = event.query.queryKey as [unknown, unknown]
        if (scope !== "folder" || typeof folder !== "string") return
        const data = event.query.state.data as
          InfiniteData<ListResponse, unknown> | undefined
        if (
          !data?.pages.length ||
          data.pages[data.pages.length - 1]!.nextCursor
        )
          return
        const listed = data.pages.flatMap((page) => page.items)
        const byKey = new Map(listed.map((entry) => [entry.key, entry]))
        setList((current) => {
          let changed = false
          const currentKey = current.items[current.index]?.key
          const known = new Set(current.items.map((entry) => entry.key))
          const claimed = new Set<string>()
          /** A renamed file: the one new name with the same content (identical copies stay ambiguous). */
          const renamed = (entry: ListItem) => {
            const candidates = listed.filter(
              (other) =>
                !other.isDir &&
                other.etag === entry.etag &&
                !known.has(other.key) &&
                !claimed.has(other.key)
            )
            if (candidates.length !== 1) return undefined
            claimed.add(candidates[0]!.key)
            return candidates[0]
          }
          const next: ListItem[] = []
          for (const entry of current.items) {
            if (parentKey(entry.key) !== folder) {
              next.push(entry)
              continue
            }
            const replacement =
              byKey.get(entry.key) ?? (entry.etag ? renamed(entry) : undefined)
            if (!replacement) {
              changed = true
              continue
            }
            const updated =
              replacement.etag === entry.etag &&
              replacement.key === entry.key &&
              replacement.size === entry.size
                ? entry
                : { ...entry, ...replacement }
            if (updated !== entry) changed = true
            next.push(updated)
          }
          if (!changed) return current
          const kept = next.findIndex((entry) => entry.key === currentKey)
          return {
            items: next,
            index: kept >= 0 ? kept : Math.min(current.index, next.length - 1),
          }
        })
      }),
    [queryClient]
  )

  React.useEffect(() => {
    if (items.length === 0) onCloseRef.current()
  }, [items.length])

  /* —— Chrome visibility ——————————————————————————————————————————————————————————— */

  const immersive = isImmersive(item)
  const lastActivity = React.useRef(0)
  const overChrome = React.useRef(false)
  const autoHide =
    hoverDevice && immersive && phase === "open" && !menuOpen && !pendingLeave

  /** Pointer or keyboard activity: the chrome comes back and the idle clock restarts. */
  const wake = React.useCallback(() => {
    lastActivity.current = performance.now()
    setChromeShown(true)
  }, [])
  React.useEffect(() => {
    if (!autoHide || !chromeShown) return
    let timer: ReturnType<typeof setTimeout>
    const tick = () => {
      const idle = performance.now() - lastActivity.current
      if (overChrome.current || idle < IDLE_MS)
        timer = setTimeout(tick, Math.max(200, IDLE_MS - idle))
      else setChromeShown(false)
    }
    lastActivity.current = Math.max(lastActivity.current, performance.now())
    timer = setTimeout(tick, IDLE_MS)
    return () => clearTimeout(timer)
  }, [autoHide, chromeShown])

  const chromeVisible =
    phase === "open" &&
    !dragging &&
    (immersive ? chromeShown && !(zoomed && !hoverDevice) : true)

  /* —— Slide events ————————————————————————————————————————————————————————————————— */

  const hudTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const events = React.useMemo<SlideEvents>(
    () => ({
      onSwipeProgress: (dx) => {
        trackAnimation.current?.stop()
        if (dx === null) {
          animateTrack(0)
          return
        }
        const { list: now } = latest.current
        const atEdge =
          (dx > 0 && now.index === 0) ||
          (dx < 0 && now.index === now.items.length - 1)
        offset.current = atEdge ? dx * 0.3 : dx
        applyTrack()
      },
      onSwipe: (direction) => navigate(direction),
      onDismissProgress: (progress) => {
        const backdrop = backdropRef.current
        if (backdrop)
          backdrop.style.opacity =
            progress === null ? "" : String(1 - progress * 0.9)
        setDragging(progress !== null)
      },
      onDismiss: () => close(),
      onSwipeUp: () => setInfoOpen(true),
      onTap: (pointerType) => {
        if (pointerType === "mouse") return
        setChromeShown((shown) => !shown)
      },
      onZoomChange: (isZoomed) => setZoomed(isZoomed),
      onZoomLevel: (percent) => {
        const hud = hudRef.current
        if (!hud) return
        if (hudTimer.current) clearTimeout(hudTimer.current)
        if (percent === null) {
          hud.dataset.visible = "false"
          return
        }
        hud.textContent = `${percent}%`
        hud.dataset.visible = "true"
        hudTimer.current = setTimeout(() => {
          hud.dataset.visible = "false"
        }, 900)
      },
    }),
    [animateTrack, applyTrack, navigate, close]
  )

  const setHandle = React.useCallback((next: SlideHandle | null) => {
    handle.current = next
  }, [])

  /* —— Actions ————————————————————————————————————————————————————————————————————— */

  const remove = React.useCallback((key: string) => {
    setList((current) => {
      const next = current.items.filter((entry) => entry.key !== key)
      if (next.length === current.items.length) return current
      return { items: next, index: Math.min(current.index, next.length - 1) }
    })
  }, [])

  const actions = React.useMemo<ChromeActions>(
    () => ({
      onClose: close,
      onInfo: () => setInfoOpen((value) => !value),
      onShare: () => openShareDialog(item),
      onDownload: () =>
        downloadFile({
          key: item.key,
          name: item.name,
          size: item.size,
          contentType: item.contentType,
        }),
      onDelete: () => {
        const target = item
        void trashItems([target]).then((ok) => {
          if (ok) remove(target.key)
        })
      },
      onMenuOpenChange: setMenuOpen,
    }),
    [close, item, remove]
  )

  const showInFolder = React.useCallback((target: ListItem) => {
    // Leave our history entry in place: the folder navigation pushes after it.
    onCloseRef.current()
    goToFolder({ folder: parentKey(target.key), reveal: target.key })
  }, [])

  React.useEffect(() => {
    infoRemembered = infoOpen
  }, [infoOpen])

  /* —— Keyboard ——————————————————————————————————————————————————————————————————— */

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const root = rootRef.current
      if (!root || latest.current.phase === "leaving") return
      const active = document.activeElement
      // A dialog or menu on top owns the keyboard.
      if (active && !root.contains(active) && inOverlay(active, root)) return
      if (event.isComposing || isEditable(event.target)) return
      const meta = event.metaKey || event.ctrlKey
      let handled = true
      switch (event.key) {
        case "ArrowLeft":
          if (meta) handled = false
          else navigate(-1)
          break
        case "ArrowRight":
          if (meta) handled = false
          else navigate(1)
          break
        case "Home":
          jumpTo(0)
          break
        case "End":
          jumpTo(latest.current.list.items.length - 1)
          break
        case "Escape":
          close()
          break
        case " ":
          if (
            (event.target as HTMLElement | null)?.closest?.(
              "button, a, [role='option']"
            )
          )
            handled = false
          else if (!handle.current?.togglePlay?.()) close()
          break
        case "+":
        case "=":
          handle.current?.zoomIn?.()
          break
        case "-":
        case "_":
          handle.current?.zoomOut?.()
          break
        case "0":
          handle.current?.resetZoom?.()
          break
        case "i":
        case "I":
          if (meta || event.altKey) handled = false
          else setInfoOpen((value) => !value)
          break
        case "Backspace":
        case "Delete":
          if (meta || event.key === "Delete") actions.onDelete()
          else handled = false
          break
        default:
          handled = false
      }
      if (handled) {
        event.preventDefault()
        event.stopPropagation()
      }
      wake()
    }
    // Capture on window: the file browser behind listens on window too and must not react.
    window.addEventListener("keydown", onKeyDown, true)
    return () => window.removeEventListener("keydown", onKeyDown, true)
  }, [actions, close, jumpTo, navigate, wake])

  // Focus moves into the viewer, stays there (the page behind may try to focus its items), and
  // goes back to where it was on close.
  React.useEffect(() => {
    const root = rootRef.current
    const previous = document.activeElement as HTMLElement | null
    root?.focus({ preventScroll: true })
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as Element | null
      if (!root || !target || root.contains(target) || inOverlay(target, root))
        return
      root.focus({ preventScroll: true })
    }
    document.addEventListener("focusin", onFocusIn)
    return () => {
      document.removeEventListener("focusin", onFocusIn)
      if (previous?.isConnected) previous.focus({ preventScroll: true })
    }
  }, [])

  // Prefetch the next-but-one renditions (neighbours are mounted and load themselves).
  React.useEffect(() => {
    for (const offsetIndex of [2, -2]) {
      const neighbour = items[index + offsetIndex]
      if (!neighbour || previewKind(neighbour) !== "image") continue
      const sources = imageSources(neighbour)
      const url = sources.view ?? sources.grid
      // Embedded, images need an Authorization header: a bare `Image` could not load them.
      if (url && getApiConfig().mode !== "embed") new Image().src = url
    }
  }, [index, items])

  /* —— Render ————————————————————————————————————————————————————————————————————— */

  const showFilmstrip = items.length > 1 && !(compact && infoOpen)
  const insets: ChromeInsets = {
    top: topSize.height,
    bottom: compact && infoOpen ? 0 : bottomSize.height,
  }
  const slideWidth = stage.width
  const slides: number[] = []
  for (
    let i = Math.max(0, index - 1);
    i <= Math.min(items.length - 1, index + 1);
    i++
  )
    slides.push(i)

  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={item.name}
      tabIndex={-1}
      data-phase={phase}
      onPointerMove={(event) => {
        if (event.pointerType === "mouse") wake()
      }}
      onKeyDownCapture={(event) => {
        if (event.key !== "Tab") return
        // Keep Tab inside the viewer.
        const root = rootRef.current
        if (!root) return
        const focusable = [
          ...root.querySelectorAll<HTMLElement>(
            "button:not([disabled]), a[href], textarea, input, [tabindex='0']"
          ),
        ].filter((node) => node.offsetParent !== null)
        if (focusable.length === 0) return
        const first = focusable[0]!
        const last = focusable[focusable.length - 1]!
        if (
          event.shiftKey &&
          (document.activeElement === first || document.activeElement === root)
        ) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }}
      className="fixed inset-0 z-40 flex flex-col overflow-hidden outline-none md:flex-row"
    >
      <div ref={backdropRef} className="absolute inset-0 bg-black" />

      <div
        ref={setStage}
        className={cn(
          "relative min-h-0 min-w-0 flex-1 overflow-hidden",
          immersive &&
            hoverDevice &&
            !chromeVisible &&
            phase === "open" &&
            "cursor-none",
          zoomed && hoverDevice && "cursor-grab active:cursor-grabbing"
        )}
      >
        <div ref={trackRef} className="absolute inset-0">
          {slideWidth > 0
            ? slides.map((i) => {
                const entry = items[i]!
                const Slide = slideFor(previewKind(entry))
                return (
                  <div
                    key={entry.key}
                    className="absolute inset-y-0"
                    style={{
                      left: (i - index) * (slideWidth + GAP),
                      width: slideWidth,
                    }}
                  >
                    <Slide
                      item={entry}
                      current={i === index && phase !== "leaving"}
                      stage={stage}
                      insets={insets}
                      reducedMotion={reducedMotion}
                      concealed={flight !== null && i === index}
                      events={events}
                      handleRef={i === index ? setHandle : noopHandle}
                    />
                  </div>
                )
              })
            : null}
        </div>

        {/* Chrome */}
        <div
          aria-hidden={!chromeVisible}
          className={cn(
            "dark pointer-events-none absolute inset-0 text-foreground transition-opacity duration-200 ease-out",
            chromeVisible ? "opacity-100" : "opacity-0"
          )}
        >
          <div
            ref={topRef}
            data-chrome
            onPointerEnter={() => (overChrome.current = true)}
            onPointerLeave={() => (overChrome.current = false)}
            className={cn(
              "absolute inset-x-0 top-0",
              chromeVisible && "pointer-events-auto",
              immersive
                ? "bg-gradient-to-b from-black/55 via-black/25 to-transparent"
                : ""
            )}
          >
            <TopBar
              item={item}
              index={index}
              total={items.length}
              compact={compact}
              infoOpen={infoOpen}
              actions={actions}
            />
          </div>

          {hoverDevice && !compact && chromeVisible ? (
            <NavArrows
              canPrevious={index > 0}
              canNext={index < items.length - 1}
              onPrevious={() => navigate(-1)}
              onNext={() => navigate(1)}
            />
          ) : null}

          <div
            ref={bottomRef}
            data-chrome
            onPointerEnter={() => (overChrome.current = true)}
            onPointerLeave={() => (overChrome.current = false)}
            className={cn(
              "absolute inset-x-0 bottom-0",
              chromeVisible && "pointer-events-auto",
              immersive
                ? "bg-gradient-to-t from-black/55 via-black/20 to-transparent"
                : ""
            )}
          >
            {showFilmstrip ? (
              <div className={cn("pt-6", compact ? "pb-1" : "pb-4")}>
                <Filmstrip
                  items={items}
                  index={index}
                  onSelect={jumpTo}
                  compact={compact}
                  reducedMotion={reducedMotion}
                />
              </div>
            ) : (
              <div className={compact ? "h-2" : "h-4"} />
            )}
            {compact && !infoOpen ? (
              <BottomToolbar infoOpen={infoOpen} actions={actions} />
            ) : null}
          </div>
        </div>

        <div
          ref={hudRef}
          aria-hidden
          data-visible="false"
          className="dark pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-background/70 px-3.5 py-1.5 numeric text-sm font-semibold text-foreground opacity-0 shadow-float backdrop-blur-md transition-opacity duration-200 data-[visible=true]:opacity-100"
        />

        <p className="sr-only" aria-live="polite">
          {t("media.position", { index: index + 1, total: items.length })} ·{" "}
          {item.name}
        </p>
      </div>

      <AnimatePresence initial={false}>
        {infoOpen && phase !== "leaving" ? (
          <motion.aside
            key="info"
            initial={
              reducedMotion
                ? { opacity: 0 }
                : compact
                  ? { y: "100%" }
                  : { x: "100%" }
            }
            animate={{ x: 0, y: 0, opacity: 1 }}
            exit={
              reducedMotion
                ? { opacity: 0 }
                : compact
                  ? { y: "100%" }
                  : { x: "100%" }
            }
            transition={{ type: "spring", stiffness: 420, damping: 42 }}
            className={cn(
              "relative z-10 shrink-0 overflow-hidden shadow-panel",
              compact
                ? "h-[52%] rounded-t-4xl"
                : "w-[22rem] border-l border-border"
            )}
          >
            {compact ? (
              <span
                aria-hidden
                className="absolute top-2 left-1/2 h-1 w-9 -translate-x-1/2 rounded-full bg-muted-foreground/30"
              />
            ) : null}
            <InfoPanel
              item={item}
              onClose={() => setInfoOpen(false)}
              onShowInFolder={showInFolder}
            />
          </motion.aside>
        ) : null}
      </AnimatePresence>

      {flight ? (
        <div
          ref={flightRef}
          aria-hidden
          className="pointer-events-none fixed top-0 left-0 z-10 origin-top-left overflow-hidden will-change-transform"
          style={{
            width: flight.base.width,
            height: flight.base.height,
            ...frameStyle(flight.from, flight.base),
          }}
        >
          <img
            src={flight.src}
            alt=""
            draggable={false}
            className="size-full object-cover"
          />
        </div>
      ) : null}

      <AlertDialog
        open={pendingLeave !== null}
        onOpenChange={(next) => (next ? undefined : setPendingLeave(null))}
      >
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("media.discardTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("media.discardDescription", { name: item.name })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("media.keepEditing")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const proceed = pendingLeave
                setPendingLeave(null)
                // The slide forgets its draft by leaving; mark it clean so the guard lets go.
                handle.current = { ...handle.current, isDirty: () => false }
                proceed?.()
              }}
            >
              {t("media.discard")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>,
    document.body
  )
}

const noopHandle = () => undefined
