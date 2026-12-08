import { THUMB_SIZES } from "@shared/constants"

import { fitWithin } from "./sizing"

export interface VideoFrame {
  blob: Blob
  /** Natural video size. */
  width: number
  height: number
  durationMs?: number
}

const TIMEOUT_MS = 20_000

function once(
  target: HTMLMediaElement,
  event: string,
  signal?: AbortSignal
): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => finish(new Error(`video ${event} timed out`)),
      TIMEOUT_MS
    )
    const onEvent = () => finish()
    const onError = () =>
      finish(
        Object.assign(new Error("video cannot be decoded"), {
          name: "EncodingError",
        })
      )
    const onAbort = () => finish(new DOMException("Aborted", "AbortError"))
    function finish(error?: Error) {
      clearTimeout(timer)
      target.removeEventListener(event, onEvent)
      target.removeEventListener("error", onError)
      signal?.removeEventListener("abort", onAbort)
      if (error) reject(error)
      else resolve()
    }
    target.addEventListener(event, onEvent, { once: true })
    target.addEventListener("error", onError, { once: true })
    signal?.addEventListener("abort", onAbort, { once: true })
  })
}

/**
 * A representative frame (about 10% in) from a same-origin URL, a signed file link or an object
 * URL. The element streams with Range requests, so only the bytes around that frame are fetched.
 */
export async function captureVideoFrame(
  src: string,
  signal?: AbortSignal,
  /** `anonymous` for a signed link on another origin (no cookie needed, the canvas stays clean). */
  crossOrigin: "use-credentials" | "anonymous" = "use-credentials"
): Promise<VideoFrame> {
  const video = document.createElement("video")
  video.muted = true
  video.playsInline = true
  video.preload = "auto"
  video.crossOrigin = crossOrigin
  try {
    const metadata = once(video, "loadedmetadata", signal)
    video.src = src
    await metadata
    const duration = Number.isFinite(video.duration) ? video.duration : 0
    const target =
      duration > 0
        ? Math.min(Math.max(duration * 0.1, 0.1), Math.max(duration - 0.1, 0))
        : 0
    const seeked = once(video, "seeked", signal)
    video.currentTime = target
    await seeked
    if (!video.videoWidth || !video.videoHeight)
      throw Object.assign(new Error("no video track"), {
        name: "EncodingError",
      })

    const size = fitWithin(
      video.videoWidth,
      video.videoHeight,
      THUMB_SIZES.view
    )
    const canvas = document.createElement("canvas")
    canvas.width = size.width
    canvas.height = size.height
    canvas.getContext("2d")!.drawImage(video, 0, 0, size.width, size.height)
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (result) =>
          result ? resolve(result) : reject(new Error("encode failed")),
        "image/jpeg",
        0.9
      )
    )
    return {
      blob,
      width: video.videoWidth,
      height: video.videoHeight,
      durationMs: duration > 0 ? Math.round(duration * 1000) : undefined,
    }
  } finally {
    video.removeAttribute("src")
    video.load()
  }
}
