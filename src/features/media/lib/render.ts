import { THUMB_SIZES } from "@shared/constants"

import type { PixelSize } from "./image-size"
import { fitWithin } from "./sizing"

/**
 * Thumbnail rendering. Runs inside the thumbnail Web Worker (OffscreenCanvas) and falls back to the
 * main thread where workers cannot draw. Decodes once at "view" size and derives "grid" from that.
 */
export interface RenderedImage {
  blob: Blob
  width: number
  height: number
}

export interface RenderedThumbs {
  grid: RenderedImage
  view: RenderedImage
}

type Canvas = OffscreenCanvas | HTMLCanvasElement

function createCanvas(width: number, height: number): Canvas {
  if (typeof OffscreenCanvas !== "undefined")
    return new OffscreenCanvas(width, height)
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  return canvas
}

function toBlob(canvas: Canvas, type: string, quality: number): Promise<Blob> {
  if ("convertToBlob" in canvas) return canvas.convertToBlob({ type, quality })
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("encode failed"))),
      type,
      quality
    )
  )
}

/** WebP where the browser can encode it (Safari cannot and silently returns PNG), else JPEG. */
async function encode(canvas: Canvas, quality: number): Promise<Blob> {
  const webp = await toBlob(canvas, "image/webp", quality)
  return webp.type === "image/webp"
    ? webp
    : toBlob(canvas, "image/jpeg", Math.min(0.9, quality + 0.05))
}

function draw(
  source: CanvasImageSource,
  width: number,
  height: number
): Canvas {
  const canvas = createCanvas(width, height)
  const context = canvas.getContext("2d") as
    CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!context) throw new Error("2d context unavailable")
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = "high"
  context.drawImage(source, 0, 0, width, height)
  return canvas
}

/**
 * `size` is the oriented pixel size from the file header. With it the decoder can downscale while
 * decoding (no full-resolution bitmap); without it — or for rotated EXIF orientations, where
 * browsers disagree on whether resizing happens before or after rotation — the image is decoded at
 * full size first.
 */
export async function renderThumbs(
  source: Blob,
  size: PixelSize | null
): Promise<RenderedThumbs> {
  let bitmap: ImageBitmap
  if (size) {
    const view = fitWithin(size.width, size.height, THUMB_SIZES.view)
    bitmap = await createImageBitmap(source, {
      imageOrientation: "from-image",
      resizeWidth: view.width,
      resizeHeight: view.height,
      resizeQuality: "high",
    })
  } else {
    const full = await createImageBitmap(source, {
      imageOrientation: "from-image",
    })
    const view = fitWithin(full.width, full.height, THUMB_SIZES.view)
    if (view.width === full.width && view.height === full.height) {
      bitmap = full
    } else {
      bitmap = await createImageBitmap(full, {
        resizeWidth: view.width,
        resizeHeight: view.height,
        resizeQuality: "high",
      })
      full.close()
    }
  }

  try {
    const grid = fitWithin(bitmap.width, bitmap.height, THUMB_SIZES.grid)
    const [viewBlob, gridBlob] = await Promise.all([
      encode(draw(bitmap, bitmap.width, bitmap.height), 0.82),
      encode(draw(bitmap, grid.width, grid.height), 0.8),
    ])
    return {
      view: { blob: viewBlob, width: bitmap.width, height: bitmap.height },
      grid: { blob: gridBlob, width: grid.width, height: grid.height },
    }
  } finally {
    bitmap.close()
  }
}
