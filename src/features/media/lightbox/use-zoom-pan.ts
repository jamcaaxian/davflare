import * as React from "react"
import { animate } from "motion"

import {
  clampTransform,
  doubleTapScale,
  fling,
  IDENTITY,
  panBounds,
  rubberBand,
  zoomAtPoint,
  type Size,
  type Transform,
} from "./zoom-math"

/**
 * Gestures for one lightbox slide: pinch / wheel / double-tap zoom anchored at the fingers or the
 * cursor, panning with rubber-band edges and a fling, and — at fit size — horizontal swipes (or
 * drags) to change items, a downward swipe to dismiss, an upward swipe for the info panel and taps
 * to toggle the chrome. Transforms are written straight to the DOM (no React render per move).
 */
export interface ZoomPanOptions {
  /** Size of the content at fit (scale 1), in px. */
  content: Size
  /** Size of the stage the content is centred in. */
  viewport: Size
  /** 1 disables zooming (videos, audio, documents). */
  maxScale: number
  /** Natural pixel size (double-tap goes to actual size when that is a useful step). */
  natural?: Size | null
  /** Only the visible slide reacts. */
  enabled: boolean
  reducedMotion: boolean
  /** Pointer-downs for which no gesture should start (native video controls, buttons…). */
  ignore?: (event: PointerEvent) => boolean
  onSwipeProgress?: (dx: number | null) => void
  onSwipe?: (direction: -1 | 1) => void
  onDismissProgress?: (progress: number | null) => void
  onDismiss?: () => void
  onSwipeUp?: () => void
  onTap?: (pointerType: string) => void
  onZoomChange?: (zoomed: boolean) => void
  /** Every applied scale (cheap: consumers compare against thresholds). */
  onScale?: (scale: number) => void
}

interface Pointer {
  x: number
  y: number
}

const DOUBLE_TAP_MS = 280
const TAP_SLOP = 6
const AXIS_LOCK = 8
const VELOCITY_WINDOW_MS = 90

export interface ZoomPanControls {
  zoomIn: () => void
  zoomOut: () => void
  reset: (animated?: boolean) => void
  toggleZoom: (px?: number, py?: number) => void
  isZoomed: () => boolean
  scale: () => number
}

export function useZoomPan(
  targetRef: React.RefObject<HTMLElement | null>,
  surfaceRef: React.RefObject<HTMLElement | null>,
  options: ZoomPanOptions
): ZoomPanControls {
  const opts = React.useRef(options)
  React.useLayoutEffect(() => {
    opts.current = options
  })
  const transform = React.useRef<Transform>(IDENTITY)
  const stopAnimation = React.useRef<(() => void) | null>(null)
  const zoomed = React.useRef(false)

  const apply = React.useCallback(() => {
    const node = targetRef.current
    if (!node) return
    const { scale, x, y } = transform.current
    node.style.transform =
      scale === 1 && x === 0 && y === 0
        ? ""
        : `translate3d(${x}px, ${y}px, 0) scale(${scale})`
    const isZoomed = scale > 1.01
    if (isZoomed !== zoomed.current) {
      zoomed.current = isZoomed
      opts.current.onZoomChange?.(isZoomed)
    }
    opts.current.onScale?.(scale)
  }, [targetRef])

  const limits = React.useCallback(() => {
    const { content, viewport, maxScale } = opts.current
    return { content, viewport, maxScale }
  }, [])

  const animateTo = React.useCallback(
    (to: Transform) => {
      stopAnimation.current?.()
      const from = { ...transform.current }
      if (opts.current.reducedMotion) {
        transform.current = to
        apply()
        return
      }
      const controls = animate(0, 1, {
        type: "spring",
        stiffness: 380,
        damping: 38,
        onUpdate: (t) => {
          transform.current = {
            scale: from.scale + (to.scale - from.scale) * t,
            x: from.x + (to.x - from.x) * t,
            y: from.y + (to.y - from.y) * t,
          }
          apply()
        },
        onComplete: () => {
          transform.current = to
          apply()
        },
      })
      stopAnimation.current = () => controls.stop()
    },
    [apply]
  )

  const zoomAt = React.useCallback(
    (scale: number, px: number, py: number, animated: boolean) => {
      const next = zoomAtPoint(
        transform.current,
        scale,
        { x: px, y: py },
        limits()
      )
      if (animated) animateTo(next)
      else {
        stopAnimation.current?.()
        transform.current = next
        apply()
      }
    },
    [animateTo, apply, limits]
  )

  const reset = React.useCallback(
    (animated = true) => {
      if (animated) animateTo(IDENTITY)
      else {
        stopAnimation.current?.()
        transform.current = IDENTITY
        apply()
      }
    },
    [animateTo, apply]
  )

  const zoomBy = React.useCallback(
    (factor: number) => zoomAt(transform.current.scale * factor, 0, 0, true),
    [zoomAt]
  )

  const toggleZoom = React.useCallback(
    (px = 0, py = 0) => {
      const { content, natural, maxScale } = opts.current
      if (maxScale <= 1) return
      if (transform.current.scale > 1.01) reset()
      else
        zoomAt(doubleTapScale(content, natural ?? null, maxScale), px, py, true)
    },
    [reset, zoomAt]
  )

  React.useEffect(() => {
    const node = surfaceRef.current
    if (!node) return
    const pointers = new Map<number, Pointer>()
    const samples: Array<{ x: number; y: number; t: number }> = []
    let gesture:
      | { kind: "none" }
      | {
          kind: "pending"
          start: Pointer
          startTime: number
          startTransform: Transform
          pointerType: string
        }
      | { kind: "pan"; start: Pointer; startTransform: Transform }
      | { kind: "swipe"; start: Pointer; startTime: number }
      | { kind: "dismiss"; start: Pointer; startTime: number }
      | { kind: "up"; start: Pointer; startTime: number }
      | {
          kind: "pinch"
          startDistance: number
          startMid: Pointer
          startTransform: Transform
        } = { kind: "none" }
    let lastTap: { time: number; point: Pointer } | null = null
    let tapTimer: ReturnType<typeof setTimeout> | null = null
    let wheelAccumulator = 0
    let wheelCooldown = 0
    let wheelSettle: ReturnType<typeof setTimeout> | null = null

    const centre = () => {
      const rect = node.getBoundingClientRect()
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    }
    const local = (point: Pointer) => {
      const c = centre()
      return { x: point.x - c.x, y: point.y - c.y }
    }
    const pair = () => [...pointers.values()] as [Pointer, Pointer]
    const midpoint = () => {
      const [a, b] = pair()
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    }
    const distance = () => {
      const [a, b] = pair()
      return Math.hypot(a.x - b.x, a.y - b.y)
    }
    const velocity = () => {
      const now = samples[samples.length - 1]
      const first = samples.find(
        (sample) => now && now.t - sample.t <= VELOCITY_WINDOW_MS
      )
      if (!now || !first || now.t === first.t) return { x: 0, y: 0 }
      return {
        x: (now.x - first.x) / (now.t - first.t),
        y: (now.y - first.y) / (now.t - first.t),
      }
    }

    const onPointerDown = (event: PointerEvent) => {
      if (!opts.current.enabled || event.button > 0) return
      if ((event.target as HTMLElement).closest("[data-no-gesture]")) return
      if (opts.current.ignore?.(event)) return
      try {
        node.setPointerCapture(event.pointerId)
      } catch {
        // Synthetic pointers (tests) cannot be captured.
      }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
      samples.length = 0
      samples.push({ x: event.clientX, y: event.clientY, t: event.timeStamp })
      stopAnimation.current?.()
      if (pointers.size === 2 && opts.current.maxScale > 1) {
        gesture = {
          kind: "pinch",
          startDistance: distance(),
          startMid: local(midpoint()),
          startTransform: { ...transform.current },
        }
        opts.current.onSwipeProgress?.(null)
        opts.current.onDismissProgress?.(null)
      } else if (pointers.size === 1) {
        gesture = {
          kind: "pending",
          start: { x: event.clientX, y: event.clientY },
          startTime: event.timeStamp,
          startTransform: { ...transform.current },
          pointerType: event.pointerType,
        }
      }
    }

    const onPointerMove = (event: PointerEvent) => {
      if (!pointers.has(event.pointerId)) return
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
      samples.push({ x: event.clientX, y: event.clientY, t: event.timeStamp })
      if (samples.length > 12) samples.shift()
      if (gesture.kind === "pinch" && pointers.size >= 2) {
        const { startDistance, startMid, startTransform } = gesture
        const { maxScale } = opts.current
        let scale = startTransform.scale * (distance() / startDistance)
        scale = Math.min(maxScale * 1.25, Math.max(0.7, scale))
        const mid = local(midpoint())
        // Keep the content point that started under the fingers under them.
        const ux = (startMid.x - startTransform.x) / startTransform.scale
        const uy = (startMid.y - startTransform.y) / startTransform.scale
        transform.current = {
          scale,
          x: mid.x - ux * scale,
          y: mid.y - uy * scale,
        }
        apply()
        return
      }
      if (gesture.kind === "none" || gesture.kind === "pinch") return
      const dx = event.clientX - gesture.start.x
      const dy = event.clientY - gesture.start.y
      if (gesture.kind === "pending") {
        if (Math.hypot(dx, dy) < AXIS_LOCK) return
        if (gesture.startTransform.scale > 1.01) {
          gesture = {
            kind: "pan",
            start: gesture.start,
            startTransform: gesture.startTransform,
          }
        } else if (Math.abs(dx) > Math.abs(dy)) {
          if (!opts.current.onSwipe) {
            gesture = { kind: "none" }
            return
          }
          gesture = {
            kind: "swipe",
            start: gesture.start,
            startTime: gesture.startTime,
          }
        } else if (dy > 0 && opts.current.onDismiss) {
          gesture = {
            kind: "dismiss",
            start: gesture.start,
            startTime: gesture.startTime,
          }
        } else if (dy < 0 && opts.current.onSwipeUp) {
          gesture = {
            kind: "up",
            start: gesture.start,
            startTime: gesture.startTime,
          }
        } else {
          gesture = { kind: "none" }
          return
        }
      }
      if (gesture.kind === "pan") {
        const { content, viewport } = opts.current
        const b = panBounds(content, viewport, gesture.startTransform.scale)
        transform.current = {
          scale: gesture.startTransform.scale,
          x: rubberBand(gesture.startTransform.x + dx, b.x),
          y: rubberBand(gesture.startTransform.y + dy, b.y),
        }
        apply()
      } else if (gesture.kind === "swipe") {
        opts.current.onSwipeProgress?.(dx)
      } else if (gesture.kind === "dismiss") {
        const progress = Math.max(0, dy)
        transform.current = {
          scale: 1 - Math.min(0.25, progress / 1600),
          x: dx * 0.6,
          y: progress,
        }
        apply()
        opts.current.onDismissProgress?.(Math.min(1, progress / 400))
      }
    }

    const onPointerUp = (event: PointerEvent) => {
      if (!pointers.has(event.pointerId)) return
      const point = pointers.get(event.pointerId)!
      pointers.delete(event.pointerId)
      const { maxScale, viewport, content } = opts.current

      if (gesture.kind === "pinch") {
        if (pointers.size === 1) {
          // One finger left: continue as a pan from here.
          const [remaining] = [...pointers.values()]
          gesture = {
            kind: "pan",
            start: remaining!,
            startTransform: { ...transform.current },
          }
          samples.length = 0
          return
        }
        const current = transform.current
        if (current.scale < 1) animateTo(IDENTITY)
        else
          animateTo(
            clampTransform(
              { ...current, scale: Math.min(maxScale, current.scale) },
              content,
              viewport
            )
          )
        gesture = { kind: "none" }
        return
      }
      if (gesture.kind === "pan") {
        const v = event.type === "pointercancel" ? { x: 0, y: 0 } : velocity()
        const current = transform.current
        animateTo(
          clampTransform(
            { ...current, x: fling(current.x, v.x), y: fling(current.y, v.y) },
            content,
            viewport
          )
        )
      } else if (gesture.kind === "swipe") {
        const dx = point.x - gesture.start.x
        const v = dx / Math.max(1, event.timeStamp - gesture.startTime)
        if (
          event.type !== "pointercancel" &&
          (Math.abs(dx) > viewport.width * 0.18 || Math.abs(v) > 0.45)
        ) {
          opts.current.onSwipe?.(dx < 0 ? 1 : -1)
        } else opts.current.onSwipeProgress?.(null)
      } else if (gesture.kind === "dismiss") {
        const dy = point.y - gesture.start.y
        const v = dy / Math.max(1, event.timeStamp - gesture.startTime)
        if (event.type !== "pointercancel" && (dy > 140 || v > 0.6))
          opts.current.onDismiss?.()
        else {
          opts.current.onDismissProgress?.(null)
          animateTo(IDENTITY)
        }
      } else if (gesture.kind === "up") {
        const dy = point.y - gesture.start.y
        if (event.type !== "pointercancel" && dy < -60)
          opts.current.onSwipeUp?.()
      } else if (gesture.kind === "pending" && event.type !== "pointercancel") {
        const moved = Math.hypot(
          point.x - gesture.start.x,
          point.y - gesture.start.y
        )
        if (moved < TAP_SLOP && event.timeStamp - gesture.startTime < 350) {
          const now = event.timeStamp
          const pointerType = gesture.pointerType
          if (
            lastTap &&
            now - lastTap.time < DOUBLE_TAP_MS &&
            Math.hypot(point.x - lastTap.point.x, point.y - lastTap.point.y) <
              40
          ) {
            if (tapTimer) clearTimeout(tapTimer)
            tapTimer = null
            lastTap = null
            const p = local(point)
            toggleZoom(p.x, p.y)
          } else {
            lastTap = { time: now, point }
            if (tapTimer) clearTimeout(tapTimer)
            tapTimer = setTimeout(() => {
              tapTimer = null
              opts.current.onTap?.(pointerType)
            }, DOUBLE_TAP_MS)
          }
        }
      }
      gesture = { kind: "none" }
    }

    const onWheel = (event: WheelEvent) => {
      if (!opts.current.enabled) return
      if ((event.target as HTMLElement).closest("[data-no-gesture]")) return
      const { maxScale, content, viewport } = opts.current
      const scale = transform.current.scale
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1
      const dx = event.deltaX * unit
      const dy = event.deltaY * unit
      const horizontal = Math.abs(dx) > Math.abs(dy) * 1.2
      // Trackpad pinches arrive as ctrl+wheel; a mouse wheel moves in whole notches without a
      // horizontal part. Plain trackpad scrolling pans a zoomed photo instead.
      const pinch = event.ctrlKey
      const notch =
        event.deltaMode !== 0 ||
        (dx === 0 && Math.abs(dy) >= 40 && Number.isInteger(dy))
      if (maxScale > 1 && (pinch || notch)) {
        event.preventDefault()
        const factor = Math.exp(-dy * (pinch ? 0.012 : 0.0025))
        const p = local({ x: event.clientX, y: event.clientY })
        zoomAt(scale * factor, p.x, p.y, false)
        if (wheelSettle) clearTimeout(wheelSettle)
        wheelSettle = setTimeout(
          () => opts.current.onScale?.(transform.current.scale),
          120
        )
        return
      }
      if (scale > 1.01) {
        event.preventDefault()
        const b = panBounds(content, viewport, scale)
        transform.current = {
          scale,
          x: Math.min(b.x, Math.max(-b.x, transform.current.x - dx)),
          y: Math.min(b.y, Math.max(-b.y, transform.current.y - dy)),
        }
        apply()
        return
      }
      if (!horizontal || !opts.current.onSwipe) return
      event.preventDefault()
      if (event.timeStamp < wheelCooldown) return
      wheelAccumulator += dx
      if (Math.abs(wheelAccumulator) > 70) {
        opts.current.onSwipe(wheelAccumulator > 0 ? 1 : -1)
        wheelAccumulator = 0
        wheelCooldown = event.timeStamp + 450
      }
    }

    node.addEventListener("pointerdown", onPointerDown)
    node.addEventListener("pointermove", onPointerMove)
    node.addEventListener("pointerup", onPointerUp)
    node.addEventListener("pointercancel", onPointerUp)
    node.addEventListener("wheel", onWheel, { passive: false })
    return () => {
      if (tapTimer) clearTimeout(tapTimer)
      if (wheelSettle) clearTimeout(wheelSettle)
      node.removeEventListener("pointerdown", onPointerDown)
      node.removeEventListener("pointermove", onPointerMove)
      node.removeEventListener("pointerup", onPointerUp)
      node.removeEventListener("pointercancel", onPointerUp)
      node.removeEventListener("wheel", onWheel)
    }
  }, [animateTo, apply, surfaceRef, toggleZoom, zoomAt])

  React.useEffect(() => () => stopAnimation.current?.(), [])

  const zoomIn = React.useCallback(() => zoomBy(1.6), [zoomBy])
  const zoomOut = React.useCallback(() => zoomBy(1 / 1.6), [zoomBy])
  return React.useMemo(
    () => ({
      zoomIn,
      zoomOut,
      reset,
      toggleZoom,
      isZoomed: () => zoomed.current,
      scale: () => transform.current.scale,
    }),
    [zoomIn, zoomOut, reset, toggleZoom]
  )
}
