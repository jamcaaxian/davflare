import type * as React from "react"
import type { ListItem, ThumbSize } from "@shared/api"

import { createDialogStore } from "@/lib/dialog-store"
import { fileUrl } from "@/lib/paths"

/**
 * Media feature — public surface.
 *
 * TODO(wave2:media): owns thumbnails (v2 pipeline, docs/architecture.md §4.6), the lightbox /
 * preview (image, video, audio, PDF, text editing) and the Photos timeline. Replace the bodies
 * below; keep the signatures (the files browser and other features already call them).
 */

export interface PreviewRequest {
  /** The file to show first. */
  item: ListItem
  /** Siblings in display order (current sort) for previous/next. Defaults to `[item]`. */
  items?: readonly ListItem[]
  /** Folder the items live in ("" = root). */
  folder: string
  /** Element the preview opens from (shared-element transition origin). */
  origin?: HTMLElement | null
}

export const previewDialog = createDialogStore<PreviewRequest>()

/** Opens the lightbox. Stub: opens the raw file in a new tab. */
export function openPreview(request: PreviewRequest): void {
  // TODO(wave2:media): previewDialog.open(request) and render the lightbox in <MediaHost/>.
  window.open(fileUrl(request.item.key), "_blank", "noopener,noreferrer")
}

export function closePreview(): void {
  previewDialog.close()
}

export interface FileThumbnailProps {
  item: ListItem
  size: ThumbSize
  /** Rendered while no thumbnail exists (or for non-visual files). */
  fallback: React.ReactNode
  className?: string
}

/**
 * Thumbnail for a grid cell / list row. Must fill its box (`object-cover`) and fall back to
 * `fallback`. Stub: always the fallback.
 */
export function FileThumbnail({ fallback }: FileThumbnailProps): React.ReactNode {
  // TODO(wave2:media): v2 thumbnail → v1 placeholder → generate-on-demand pipeline.
  return fallback
}

export interface PhotoGridProps {
  /** Items in display order; non-visual files are rendered as compact tiles. */
  items: readonly ListItem[]
  /** Folder the items live in ("" = root). */
  folder: string
  /** Scroll container the grid virtualises against. */
  scrollElement: HTMLElement | null
  isSelected?: (key: string) => boolean
  /** Click on a tile (the browser applies its selection rules; plain clicks usually open). */
  onItemClick?: (item: ListItem, event: React.MouseEvent<HTMLElement>) => void
  onItemContextMenu?: (item: ListItem, event: React.MouseEvent<HTMLElement>) => void
  /** Extra per-tile UI drawn by the browser (selection check, drag handle…). */
  renderOverlay?: (item: ListItem) => React.ReactNode
}

/**
 * Justified, virtualised photo layout (rows keep each photo's aspect ratio). Used by the file
 * browser's "photos" view and by the Photos timeline. Stub: renders nothing.
 */
export function PhotoGrid(_props: PhotoGridProps): React.ReactNode {
  // TODO(wave2:media): justified rows from known aspect ratios (`/api/list?media=1`), virtualised.
  return null
}

export interface UploadedFile {
  /** The object key the file was stored under. */
  key: string
  /** R2 ETag of the stored object (v2 thumbnails are addressed by it). */
  etag: string
  size: number
}

/**
 * Called by the transfers engine after each successful upload, with the local `File` still in
 * memory. Generates the v2 thumbnails (and EXIF metadata) from the local bytes and stores them
 * (`PUT /api/thumbs/:etag/:size`, `POST /api/photos/meta`), so no device ever downloads the original
 * just to build a thumbnail. Must never throw and must self-throttle (decoding is expensive).
 * Stub: no-op.
 */
export async function handleUploadedFile(_file: File, _uploaded: UploadedFile): Promise<void> {
  // TODO(wave2:media): queue local thumbnail generation for visual files.
}

/** Mounted once by the app shell; renders the lightbox. */
export function MediaHost(): React.ReactNode {
  // TODO(wave2:media): <Lightbox/> bound to previewDialog.
  return null
}
