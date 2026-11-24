import type { ListItem } from "@shared/api"

import type { Size } from "./zoom-math"

/** Gesture outcomes a slide reports to the lightbox (only the current slide sends them). */
export interface SlideEvents {
  onSwipeProgress: (dx: number | null) => void
  onSwipe: (direction: -1 | 1) => void
  onDismissProgress: (progress: number | null) => void
  onDismiss: () => void
  onSwipeUp: () => void
  onTap: (pointerType: string) => void
  onZoomChange: (zoomed: boolean) => void
  /** Zoom level relative to the original's pixels (1 = 100 %), for the zoom readout. */
  onZoomLevel: (percent: number | null) => void
}

/** What the lightbox can ask of the current slide. */
export interface SlideHandle {
  zoomIn?: () => void
  zoomOut?: () => void
  resetZoom?: () => void
  /** Toggles playback; false when the slide has nothing to play. */
  togglePlay?: () => boolean
  /** Unsaved edits that closing or moving on would lose. */
  isDirty?: () => boolean
  /** On-screen rect of the picture (with zoom/drag applied) and its source, for the closing flight. */
  flight?: () => { rect: DOMRect; src: string; aspect: number } | null
}

/** Space the floating chrome covers; documents lay out inside it, photos ignore it. */
export interface ChromeInsets {
  top: number
  bottom: number
}

export interface SlideProps {
  item: ListItem
  /** The visible slide (neighbours are mounted for prefetching but stay inert). */
  current: boolean
  stage: Size
  insets: ChromeInsets
  reducedMotion: boolean
  /** Hidden while the shared-element flight covers it. */
  concealed: boolean
  events: SlideEvents
  handleRef: (handle: SlideHandle | null) => void
}
