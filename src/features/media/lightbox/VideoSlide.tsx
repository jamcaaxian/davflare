import * as React from "react"
import { unquoteEtag } from "@shared/api/thumbs"

import { fileUrl, thumbUrl } from "@/lib/paths"

import { aspectOf } from "../components/PhotoGrid"
import { useMediaSrc } from "../lib/hooks"
import { containRect } from "../lib/sizing"
import { getThumb } from "../lib/thumb-store"
import { play, togglePlayback } from "./playback"
import type { SlideProps } from "./types"
import { useZoomPan } from "./use-zoom-pan"

/** Height of the native control bar: presses there belong to the player, not to our gestures. */
const CONTROLS_ZONE = 64

/**
 * A video: the native player (Range requests stream it), sized to fit, poster from the v2
 * thumbnail. It plays when it becomes the current slide and pauses when it leaves.
 */
export function VideoSlide({
  item,
  current,
  stage,
  reducedMotion,
  concealed,
  events,
  handleRef,
}: SlideProps) {
  const surfaceRef = React.useRef<HTMLDivElement>(null)
  const frameRef = React.useRef<HTMLDivElement>(null)
  const videoRef = React.useRef<HTMLVideoElement>(null)
  const [aspect, setAspect] = React.useState(() => aspectOf(item))
  const etag = item.etag ? unquoteEtag(item.etag) : null
  const poster = etag
    ? item.media
      ? thumbUrl(etag, "view")
      : (getThumb(etag).localUrl ?? thumbUrl(etag, "grid"))
    : null
  const posterSrc = useMediaSrc(poster)
  const src = useMediaSrc(fileUrl(item.key))
  const fit = containRect(aspect, stage)

  useZoomPan(frameRef, surfaceRef, {
    content: { width: fit.width, height: fit.height },
    viewport: stage,
    maxScale: 1,
    enabled: current,
    reducedMotion,
    ignore: (event) => {
      const video = videoRef.current
      if (!video || !video.contains(event.target as Node)) return false
      const rect = video.getBoundingClientRect()
      return event.clientY > rect.bottom - CONTROLS_ZONE
    },
    onSwipeProgress: events.onSwipeProgress,
    onSwipe: events.onSwipe,
    onDismissProgress: events.onDismissProgress,
    onDismiss: events.onDismiss,
    onSwipeUp: events.onSwipeUp,
    // A click on the picture is the player's (play/pause); touch taps toggle our chrome.
    onTap: (pointerType) => {
      if (pointerType !== "mouse") events.onTap(pointerType)
    },
  })

  React.useEffect(() => {
    const video = videoRef.current
    if (!video) return
    if (current) play(video)
    else video.pause()
  }, [current, src])

  React.useEffect(() => {
    if (!current) return
    handleRef({
      togglePlay: () => togglePlayback(videoRef.current),
      flight: () => {
        const node = frameRef.current
        return node && posterSrc && item.media
          ? { rect: node.getBoundingClientRect(), src: posterSrc, aspect }
          : null
      },
    })
    return () => handleRef(null)
  }, [current, handleRef, posterSrc, aspect, item.media])

  return (
    <div
      ref={surfaceRef}
      className="dark absolute inset-0 touch-none overflow-hidden text-foreground select-none"
      aria-hidden={!current}
    >
      <div
        ref={frameRef}
        className="absolute origin-center"
        style={{
          left: fit.left,
          top: fit.top,
          width: fit.width,
          height: fit.height,
          visibility: concealed ? "hidden" : undefined,
        }}
      >
        {src ? (
          <video
            ref={videoRef}
            src={src}
            poster={posterSrc ?? undefined}
            controls={current}
            playsInline
            preload={current ? "auto" : "none"}
            aria-label={item.name}
            onLoadedMetadata={(event) => {
              const { videoWidth: w, videoHeight: h } = event.currentTarget
              if (w > 0 && h > 0 && Math.abs(w / h - aspect) / aspect > 0.01)
                setAspect(w / h)
            }}
            className="size-full bg-black object-contain"
          />
        ) : null}
      </div>
    </div>
  )
}
