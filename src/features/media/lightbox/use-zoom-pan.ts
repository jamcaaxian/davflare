import * as React from "react"
import { animate } from "motion"

/**
 * Gestures for the lightbox image: pinch / wheel / double-tap zoom anchored at the fingers or the
 * cursor, panning with rubber-band edges, and — at fit size — horizontal swipes to change photos,
 * a downward swipe to dismiss and taps to toggle the chrome. Transforms are written straight to the
 * DOM (no React render per pointer move).
 */
export interface ZoomPanOptions {
  /** Size of the image at fit (scale 1), in px. */
  content: { width: number; height: number }
  /** Size of the stage the image is centred in. */
  viewport: { width: number; height: number }
  maxScale: number
  /** Only the visible slide reacts. */
  enabled: boolean
  reducedMotion: boolean
  onSwipeProgress?: (dx: number | null) => void
  onSwipe?: (direction: -1 | 1) => void
  onDismissProgress?: (progress: number | null) => void
  onDismiss?: () => void
  onTap?: () => void
  onZoomChange?: (zoomed: boolean) => void
}

interface Transform {
  scale: number
  x: number
  y: number
}

interface Pointer {
  x: number
  y: number
}

const DOUBLE_TAP_MS = 280
const TAP_SLOP = 6
const AXIS_LOCK = 8

export function useZoomPan(target: React.RefObject<HTMLElement | null>, surface: React.RefObject<HTMLElement | null>, options: ZoomPanOptions) {
  const opts = React.useRef(options)
  opts.current = options
  const transform = React.useRef<Transform>({ scale: 1, x: 0, y: 0 })
  const stopAnimation = React.useRef<(() => void) | null>(null)
  const zoomed = React.useRef(false)

  const apply = React.useCallback(() => {
    const node = target.current
    if (!node) return
    const { scale, x, y } = transform.current
    node.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale})`
    const isZoomed = scale > 1.01
    if (isZoomed !== zoomed.current) {
      zoomed.current = isZoomed
      opts.current.onZoomChange?.(isZoomed)
    }
  }, [target])

  const bounds = React.useCallback((scale: number) => {
    const { content, viewport } = opts.current
    return {
      x: Math.max(0, (content.width * scale - viewport.width) / 2),
      y: Math.max(0, (content.height * scale - viewport.height) / 2),
    }
  }, [])

  const clampTo = React.useCallback(
    (next: Transform): Transform => {
      const b = bounds(next.scale)
      return { scale: next.scale, x: Math.min(b.x, Math.max(-b.x, next.x)), y: Math.min(b.y, Math.max(-b.y, next.y)) }
    },
    [bounds]
  )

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
      })
      stopAnimation.current = () => controls.stop()
    },
    [apply]
  )

  /** Zoom to `scale` keeping the viewport point (px, relative to the stage centre) fixed. */
  const zoomAt = React.useCallback(
    (scale: number, px: number, py: number, animated: boolean) => {
      const { maxScale } = opts.current
      const current = transform.current
      const nextScale = Math.min(maxScale, Math.max(1, scale))
      const ratio = nextScale / current.scale
      const next = clampTo({ scale: nextScale, x: px - (px - current.x) * ratio, y: py - (py - current.y) * ratio })
      if (animated) animateTo(next)
      else {
        stopAnimation.current?.()
        transform.current = next
        apply()
      }
    },
    [animateTo, apply, clampTo]
  )

  const reset = React.useCallback(
    (animated = true) => {
      if (animated) animateTo({ scale: 1, x: 0, y: 0 })
      else {
        stopAnimation.current?.()
        transform.current = { scale: 1, x: 0, y: 0 }
        apply()
      }
    },
    [animateTo, apply]
  )

  const zoomBy = React.useCallback(
    (factor: number) => {
      const current = transform.current
      zoomAt(current.scale * factor, 0, 0, true)
    },
    [zoomAt]
  )

  const toggleZoom = React.useCallback(
    (px = 0, py = 0) => {
      if (transform.current.scale > 1.01) reset()
      else zoomAt(Math.min(2.5, opts.current.maxScale), px, py, true)
    },
    [reset, zoomAt]
  )

  React.useEffect(() => {
    const node = surface.current
    if (!node) return
    const pointers = new Map<number, Pointer>()
    let gesture:
      | { kind: "none" }
      | { kind: "pending"; start: Pointer; startTime: number; startTransform: Transform }
      | { kind: "pan"; start: Pointer; startTransform: Transform }
      | { kind: "swipe"; start: Pointer; startTime: number }
      | { kind: "dismiss"; start: Pointer; startTime: number }
      | { kind: "pinch"; startDistance: number; startMid: Pointer; startTransform: Transform } = { kind: "none" }
    let lastTap: { time: number; point: Pointer } | null = null
    let tapTimer: ReturnType<typeof setTimeout> | null = null
    let wheelAccumulator = 0
    let wheelCooldown = 0

    const centre = () => {
      const rect = node.getBoundingClientRect()
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    }
    const local = (point: Pointer) => {
      const c = centre()
      return { x: point.x - c.x, y: point.y - c.y }
    }
    const midpoint = () => {
      const [a, b] = [...pointers.values()]
      return { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 }
    }
    const distance = () => {
      const [a, b] = [...pointers.values()]
      return Math.hypot(a!.x - b!.x, a!.y - b!.y)
    }
    const rubber = (value: number, limit: number) => {
      if (Math.abs(value) <= limit) return value
      const excess = Math.abs(value) - limit
      return Math.sign(value) * (limit + excess * 0.35)
    }

    const onPointerDown = (event: PointerEvent) => {
      if (!opts.current.enabled || event.button > 0) return
      if ((event.target as HTMLElement).closest("[data-no-gesture]")) return
      node.setPointerCapture(event.pointerId)
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
      stopAnimation.current?.()
      if (pointers.size === 2) {
        gesture = { kind: "pinch", startDistance: distance(), startMid: local(midpoint()), startTransform: { ...transform.current } }
        opts.current.onSwipeProgress?.(null)
        opts.current.onDismissProgress?.(null)
      } else if (pointers.size === 1) {
        gesture = {
          kind: "pending",
          start: { x: event.clientX, y: event.clientY },
          startTime: event.timeStamp,
          startTransform: { ...transform.current },
        }
      }
    }

    const onPointerMove = (event: PointerEvent) => {
      if (!pointers.has(event.pointerId)) return
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
      if (gesture.kind === "pinch" && pointers.size >= 2) {
        const { startDistance, startMid, startTransform } = gesture
        const { maxScale } = opts.current
        let scale = startTransform.scale * (distance() / startDistance)
        scale = Math.min(maxScale * 1.25, Math.max(0.7, scale))
        const mid = local(midpoint())
        // Keep the content point that started under the fingers under them.
        const ux = (startMid.x - startTransform.x) / startTransform.scale
        const uy = (startMid.y - startTransform.y) / startTransform.scale
        transform.current = { scale, x: mid.x - ux * scale, y: mid.y - uy * scale }
        apply()
        return
      }
      if (gesture.kind === "none" || gesture.kind === "pinch") return
      const dx = event.clientX - gesture.start.x
      const dy = event.clientY - gesture.start.y
      if (gesture.kind === "pending") {
        if (Math.hypot(dx, dy) < AXIS_LOCK) return
        if (gesture.startTransform.scale > 1.01) {
          gesture = { kind: "pan", start: gesture.start, startTransform: gesture.startTransform }
        } else if (Math.abs(dx) > Math.abs(dy)) {
          gesture = { kind: "swipe", start: gesture.start, startTime: gesture.startTime }
        } else if (dy > 0 && opts.current.onDismiss) {
          gesture = { kind: "dismiss", start: gesture.start, startTime: gesture.startTime }
        } else {
          gesture = { kind: "none" }
          return
        }
      }
      if (gesture.kind === "pan") {
        const b = bounds(gesture.startTransform.scale)
        transform.current = {
          scale: gesture.startTransform.scale,
          x: rubber(gesture.startTransform.x + dx, b.x),
          y: rubber(gesture.startTransform.y + dy, b.y),
        }
        apply()
      } else if (gesture.kind === "swipe") {
        opts.current.onSwipeProgress?.(dx)
      } else if (gesture.kind === "dismiss") {
        const progress = Math.max(0, dy)
        transform.current = { scale: 1 - Math.min(0.25, progress / 1600), x: dx * 0.6, y: progress }
        apply()
        opts.current.onDismissProgress?.(Math.min(1, progress / 400))
      }
    }

    const onPointerUp = (event: PointerEvent) => {
      if (!pointers.has(event.pointerId)) return
      const point = pointers.get(event.pointerId)!
      pointers.delete(event.pointerId)
      const { maxScale, viewport } = opts.current

      if (gesture.kind === "pinch") {
        if (pointers.size === 1) {
          // One finger left: continue as a pan from here.
          const [remaining] = [...pointers.values()]
          gesture = { kind: "pan", start: remaining!, startTransform: { ...transform.current } }
          return
        }
        const current = transform.current
        if (current.scale < 1) animateTo({ scale: 1, x: 0, y: 0 })
        else animateTo(clampTo({ ...current, scale: Math.min(maxScale, current.scale) }))
        gesture = { kind: "none" }
        return
      }
      if (gesture.kind === "pan") {
        animateTo(clampTo(transform.current))
      } else if (gesture.kind === "swipe") {
        const dx = point.x - gesture.start.x
        const velocity = dx / Math.max(1, event.timeStamp - gesture.startTime)
        if (Math.abs(dx) > viewport.width * 0.18 || Math.abs(velocity) > 0.45) opts.current.onSwipe?.(dx < 0 ? 1 : -1)
        else opts.current.onSwipeProgress?.(null)
      } else if (gesture.kind === "dismiss") {
        const dy = point.y - gesture.start.y
        const velocity = dy / Math.max(1, event.timeStamp - gesture.startTime)
        if (dy > 140 || velocity > 0.6) opts.current.onDismiss?.()
        else {
          opts.current.onDismissProgress?.(null)
          animateTo({ scale: 1, x: 0, y: 0 })
        }
      } else if (gesture.kind === "pending") {
        const moved = Math.hypot(point.x - gesture.start.x, point.y - gesture.start.y)
        if (moved < TAP_SLOP && event.timeStamp - gesture.startTime < 350) {
          const now = event.timeStamp
          if (lastTap && now - lastTap.time < DOUBLE_TAP_MS && Math.hypot(point.x - lastTap.point.x, point.y - lastTap.point.y) < 40) {
            if (tapTimer) clearTimeout(tapTimer)
            tapTimer = null
            lastTap = null
            const p = local(point)
            toggleZoom(p.x, p.y)
          } else {
            lastTap = { time: now, point }
            tapTimer = setTimeout(() => {
              tapTimer = null
              opts.current.onTap?.()
            }, DOUBLE_TAP_MS)
          }
        }
      }
      gesture = { kind: "none" }
    }

    const onWheel = (event: WheelEvent) => {
      if (!opts.current.enabled) return
      if ((event.target as HTMLElement).closest("[data-no-gesture]")) return
      event.preventDefault()
      const scale = transform.current.scale
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1
      const dx = event.deltaX * unit
      const dy = event.deltaY * unit
      // Trackpad pinch arrives as ctrl+wheel; a mouse wheel zooms too.
      const horizontal = Math.abs(dx) > Math.abs(dy) * 1.2
      if (!event.ctrlKey && scale > 1.01) {
        const b = bounds(scale)
        transform.current = {
          scale,
          x: Math.min(b.x, Math.max(-b.x, transform.current.x - dx)),
          y: Math.min(b.y, Math.max(-b.y, transform.current.y - dy)),
        }
        apply()
        return
      }
      if (!event.ctrlKey && horizontal) {
        if (event.timeStamp < wheelCooldown) return
        wheelAccumulator += dx
        if (Math.abs(wheelAccumulator) > 70) {
          opts.current.onSwipe?.(wheelAccumulator > 0 ? 1 : -1)
          wheelAccumulator = 0
          wheelCooldown = event.timeStamp + 450
        }
        return
      }
      const factor = Math.exp(-dy * (event.ctrlKey ? 0.012 : 0.0025))
      const p = local({ x: event.clientX, y: event.clientY })
      zoomAt(scale * factor, p.x, p.y, false)
    }

    node.addEventListener("pointerdown", onPointerDown)
    node.addEventListener("pointermove", onPointerMove)
    node.addEventListener("pointerup", onPointerUp)
    node.addEventListener("pointercancel", onPointerUp)
    node.addEventListener("wheel", onWheel, { passive: false })
    return () => {
      if (tapTimer) clearTimeout(tapTimer)
      node.removeEventListener("pointerdown", onPointerDown)
      node.removeEventListener("pointermove", onPointerMove)
      node.removeEventListener("pointerup", onPointerUp)
      node.removeEventListener("pointercancel", onPointerUp)
      node.removeEventListener("wheel", onWheel)
    }
  }, [animateTo, apply, bounds, clampTo, surface, toggleZoom, zoomAt])

  React.useEffect(() => () => stopAnimation.current?.(), [])

  return {
    zoomIn: React.useCallback(() => zoomBy(1.6), [zoomBy]),
    zoomOut: React.useCallback(() => zoomBy(1 / 1.6), [zoomBy]),
    reset,
    toggleZoom,
    isZoomed: () => zoomed.current,
    scale: () => transform.current.scale,
  }
}
