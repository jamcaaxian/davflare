import type { ThumbSize } from "@shared/api/thumbs"
import { THUMB_SIZES } from "@shared/constants"

/** Target justified row height: 160 px on phones, growing with the container to 260 px. */
export function targetRowHeight(width: number): number {
  return Math.round(Math.min(260, Math.max(160, 120 + width * 0.1)))
}

/** Gap between photos: tight on phones, a little air on large screens. */
export function photoGap(width: number): number {
  return width < 640 ? 3 : 6
}

/** The smallest v2 size that stays sharp for `cssPixels` (longest displayed edge) on this screen. */
export function pickThumbSize(
  cssPixels: number,
  dpr = globalThis.devicePixelRatio || 1
): ThumbSize {
  return cssPixels * dpr <= THUMB_SIZES.grid * 1.15 ? "grid" : "view"
}

/** Scale (never up) so the longest edge is at most `maxEdge`. */
export function fitWithin(
  width: number,
  height: number,
  maxEdge: number
): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/** Largest rect with the given aspect ratio that fits inside `box` (CSS `object-fit: contain`). */
export function containRect(
  aspect: number,
  box: { width: number; height: number }
): { width: number; height: number; left: number; top: number } {
  let width = box.width
  let height = width / aspect
  if (height > box.height) {
    height = box.height
    width = height * aspect
  }
  return {
    width,
    height,
    left: (box.width - width) / 2,
    top: (box.height - height) / 2,
  }
}
