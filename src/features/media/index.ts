import * as React from "react"
import type { ListItem } from "@shared/api"
import { unquoteEtag } from "@shared/api/thumbs"

import { createDialogStore } from "@/lib/dialog-store"

import { LightboxBoundary } from "./components/LightboxBoundary"
import {
  PhotoGrid as PhotoGridView,
  type PhotoGridProps,
} from "./components/PhotoGrid"
import { isThumbnailable } from "./lib/kinds"
import { enqueueLocalThumbnail } from "./lib/queue"

/**
 * Media feature — public surface: thumbnails (v2 pipeline, docs/architecture.md §4.6), the
 * justified photo grid, the lightbox / preview and the Photos timeline.
 */

export { useMediaSrc } from "./lib/hooks"
export {
  FileThumbnail,
  type FileThumbnailProps,
} from "./components/FileThumbnail"
export type { PhotoGridProps } from "./components/PhotoGrid"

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

interface OpenRequest extends PreviewRequest {
  /** Each open gets a fresh viewer (and its own history entry). */
  id: number
}

const previewDialog = createDialogStore<OpenRequest>()
let openCount = 0

/** Opens the lightbox (images, video, audio, PDF, text/code/Markdown, everything else as info). */
export function openPreview(request: PreviewRequest): void {
  previewDialog.open({ ...request, id: ++openCount })
}

export function closePreview(): void {
  previewDialog.close()
}

/**
 * Justified, virtualised photo layout (rows keep each photo's aspect ratio). Used by the file
 * browser's "photos" view and by the Photos timeline. Plain clicks open the lightbox unless the
 * caller handles `onItemClick`.
 */
export function PhotoGrid(props: PhotoGridProps): React.ReactNode {
  return React.createElement(PhotoGridView, {
    onOpen: (item, origin, items) =>
      openPreview({ item, items, folder: props.folder, origin }),
    ...props,
  })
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
 * just to build a thumbnail. Never throws; the queue throttles the expensive decoding.
 */
export async function handleUploadedFile(
  file: File,
  uploaded: UploadedFile
): Promise<void> {
  try {
    const item = { name: uploaded.key, contentType: file.type }
    if (!isThumbnailable(item) || !uploaded.etag) return
    enqueueLocalThumbnail({
      key: uploaded.key,
      etag: unquoteEtag(uploaded.etag),
      contentType: file.type || undefined,
      size: uploaded.size,
      file,
    })
  } catch {
    // Thumbnails are best effort; an upload never fails because of them.
  }
}

const loadLightbox = () => import("./lightbox/Lightbox")
const Lightbox = React.lazy(loadLightbox)

/** Mounted once by the app shell; renders the lightbox while it is open (and while it animates out). */
export function MediaHost(): React.ReactNode {
  const { payload, isOpen } = previewDialog.use()
  const [shown, setShown] = React.useState<number | null>(null)
  if (isOpen && payload && shown !== payload.id) setShown(payload.id)

  // Fetch the viewer's code once the app is idle, so the first open is instant.
  React.useEffect(() => {
    const idle = (
      globalThis as {
        requestIdleCallback?: (
          cb: () => void,
          options?: { timeout: number }
        ) => number
      }
    ).requestIdleCallback
    // A failed prefetch is reported by Vite (`vite:preloadError`); opening it handles the error.
    const prefetch = () => void loadLightbox().catch(() => undefined)
    const handle = idle
      ? idle(prefetch, { timeout: 2500 })
      : window.setTimeout(prefetch, 2000)
    return () => {
      const cancel = (
        globalThis as { cancelIdleCallback?: (id: number) => void }
      ).cancelIdleCallback
      if (idle && cancel) cancel(handle)
      else window.clearTimeout(handle)
    }
  }, [])

  if (!payload || shown !== payload.id) return null
  return React.createElement(
    LightboxBoundary,
    {
      key: payload.id,
      onError: () => {
        closePreview()
        setShown(null)
      },
    },
    React.createElement(
      React.Suspense,
      { fallback: null },
      React.createElement(Lightbox, {
        request: payload,
        open: isOpen,
        onClose: closePreview,
        onExited: () => setShown(null),
      })
    )
  )
}
