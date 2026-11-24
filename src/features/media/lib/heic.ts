/**
 * HEIC/HEIF → JPEG for browsers that cannot decode HEIC (everything but Safari). The WASM decoder
 * is loaded on first use and conversions run one at a time: a full-resolution HEIC decode needs
 * tens of megabytes.
 */
let queue: Promise<unknown> = Promise.resolve()

export function heicToJpeg(blob: Blob): Promise<Blob> {
  const run = async () => {
    const { heicTo } = await import("heic-to")
    return heicTo({ blob, type: "image/jpeg", quality: 0.92 })
  }
  const result = queue.then(run, run)
  queue = result.catch(() => undefined)
  return result
}
