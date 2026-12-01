/**
 * Zoom geometry for the lightbox. The zoomed element is centred in the stage and scaled about its
 * centre; `x`/`y` translate it from there. All points are relative to the stage centre.
 */
export interface Size {
  width: number
  height: number
}

export interface Transform {
  scale: number
  x: number
  y: number
}

export const IDENTITY: Transform = { scale: 1, x: 0, y: 0 }

/** Largest translation that keeps the scaled content covering the stage (0 on an axis that fits). */
export function panBounds(
  content: Size,
  viewport: Size,
  scale: number
): { x: number; y: number } {
  return {
    x: Math.max(0, (content.width * scale - viewport.width) / 2),
    y: Math.max(0, (content.height * scale - viewport.height) / 2),
  }
}

/** Keeps the content inside its pan bounds. */
export function clampTransform(
  t: Transform,
  content: Size,
  viewport: Size
): Transform {
  const b = panBounds(content, viewport, t.scale)
  return {
    scale: t.scale,
    x: Math.min(b.x, Math.max(-b.x, t.x)),
    y: Math.min(b.y, Math.max(-b.y, t.y)),
  }
}

/**
 * Zooms to `scale` (clamped to [1, maxScale]) keeping the stage point `point` fixed: the content
 * under the cursor or between the fingers stays there.
 */
export function zoomAtPoint(
  t: Transform,
  scale: number,
  point: { x: number; y: number },
  limits: { content: Size; viewport: Size; maxScale: number }
): Transform {
  const next = Math.min(limits.maxScale, Math.max(1, scale))
  const ratio = next / t.scale
  return clampTransform(
    {
      scale: next,
      x: point.x - (point.x - t.x) * ratio,
      y: point.y - (point.y - t.y) * ratio,
    },
    limits.content,
    limits.viewport
  )
}

/** Past an edge the content follows the finger at a third of the speed (rubber band). */
export function rubberBand(
  value: number,
  limit: number,
  factor = 0.35
): number {
  if (Math.abs(value) <= limit) return value
  const excess = Math.abs(value) - limit
  return Math.sign(value) * (limit + excess * factor)
}

/** Scale at which one image pixel covers one CSS pixel. */
export function actualSizeScale(fit: Size, natural: Size | null): number {
  if (!natural || fit.width <= 0) return 1
  return natural.width / fit.width
}

/**
 * How far an image may zoom: at least 4×, and far enough to inspect single pixels of large
 * originals (2× their actual size), capped so tiny fits do not zoom forever.
 */
export function maxZoomScale(fit: Size, natural: Size | null): number {
  return Math.min(16, Math.max(4, actualSizeScale(fit, natural) * 2))
}

/** Double-tap target: actual size when that is a meaningful step up, else 2.5×. */
export function doubleTapScale(
  fit: Size,
  natural: Size | null,
  maxScale: number
): number {
  const actual = actualSizeScale(fit, natural)
  const target = actual >= 1.6 && actual <= 4 ? actual : 2.5
  return Math.min(maxScale, target)
}

/** Projects a release velocity (px/ms) into a resting point, like a decelerating fling. */
export function fling(
  position: number,
  velocity: number,
  decelerationMs = 220
): number {
  return position + velocity * decelerationMs
}
