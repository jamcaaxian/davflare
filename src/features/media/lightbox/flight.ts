import { containRect } from "../lib/sizing"

/**
 * Shared-element geometry. A picture in flight is described by the rect the WHOLE image occupies
 * (`image`, keeps its aspect ratio) and the part of it that is visible (`clip`, screen coords):
 * a grid tile shows a centred crop (object-cover), the lightbox shows all of it at fit, a zoomed
 * photo shows whatever the stage reveals. Interpolating both gives the crop-morphing flight.
 */
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface FlightFrame {
  image: Rect
  clip: Rect
  radius: number
}

export function toRect(r: {
  left: number
  top: number
  width: number
  height: number
}): Rect {
  return { x: r.left, y: r.top, width: r.width, height: r.height }
}

/** The whole image behind a tile that shows it with `object-fit: cover`. */
export function coverImageRect(tile: Rect, aspect: number): Rect {
  let width = tile.width
  let height = width / aspect
  if (height < tile.height) {
    height = tile.height
    width = height * aspect
  }
  return {
    x: tile.x + (tile.width - width) / 2,
    y: tile.y + (tile.height - height) / 2,
    width,
    height,
  }
}

/** Where the image sits at fit inside `stage` (object-fit: contain). */
export function fitImageRect(stage: Rect, aspect: number): Rect {
  const fit = containRect(aspect, { width: stage.width, height: stage.height })
  return {
    x: stage.x + fit.left,
    y: stage.y + fit.top,
    width: fit.width,
    height: fit.height,
  }
}

export function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  const right = Math.min(a.x + a.width, b.x + b.width)
  const bottom = Math.min(a.y + a.height, b.y + b.height)
  return right > x && bottom > y
    ? { x, y, width: right - x, height: bottom - y }
    : null
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

function lerpRect(a: Rect, b: Rect, t: number): Rect {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    width: lerp(a.width, b.width, t),
    height: lerp(a.height, b.height, t),
  }
}

export function interpolateFrame(
  from: FlightFrame,
  to: FlightFrame,
  t: number
): FlightFrame {
  return {
    image: lerpRect(from.image, to.image, t),
    clip: lerpRect(from.clip, to.clip, t),
    radius: Math.max(0, lerp(from.radius, to.radius, t)),
  }
}

/**
 * CSS for a frame, for an element whose box is `base` (width × height, the image's size at the
 * end of the flight) anchored at the top-left: a uniform scale + translate places the image, and a
 * clip-path inset (in the element's own, unscaled units) crops it.
 */
export function frameStyle(
  frame: FlightFrame,
  base: { width: number; height: number }
): { transform: string; clipPath: string } {
  const scale = frame.image.width / base.width
  const top = Math.max(0, (frame.clip.y - frame.image.y) / scale)
  const left = Math.max(0, (frame.clip.x - frame.image.x) / scale)
  const bottom = Math.max(
    0,
    (frame.image.y + frame.image.height - frame.clip.y - frame.clip.height) /
      scale
  )
  const right = Math.max(
    0,
    (frame.image.x + frame.image.width - frame.clip.x - frame.clip.width) /
      scale
  )
  const radius = frame.radius / scale
  return {
    transform: `translate3d(${frame.image.x}px, ${frame.image.y}px, 0) scale(${scale})`,
    clipPath: `inset(${top}px ${right}px ${bottom}px ${left}px round ${radius}px)`,
  }
}

/** Whether a rect is meaningfully on screen (a tile scrolled away cannot be flown back to). */
export function isOnScreen(
  rect: Rect,
  viewport: { width: number; height: number }
): boolean {
  const visible = intersect(rect, {
    x: 0,
    y: 0,
    width: viewport.width,
    height: viewport.height,
  })
  return Boolean(
    visible &&
    visible.width * visible.height >= rect.width * rect.height * 0.5 &&
    rect.width >= 8
  )
}
