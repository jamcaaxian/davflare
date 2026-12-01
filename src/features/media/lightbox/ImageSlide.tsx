import * as React from "react"
import { unquoteEtag } from "@shared/api/thumbs"
import { ImageOffIcon } from "lucide-react"

import { Spinner } from "@/components/ui/spinner"
import { useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { aspectOf } from "../components/PhotoGrid"
import { mediaApi } from "../lib/api"
import { heicToJpeg } from "../lib/heic"
import { useMediaSrc } from "../lib/hooks"
import { containRect } from "../lib/sizing"
import { learnAspect } from "../lib/thumb-store"
import { imageSources, needsOriginal } from "./sources"
import { SlideMessage } from "./SlideMessage"
import type { SlideProps } from "./types"
import { useZoomPan } from "./use-zoom-pan"
import { actualSizeScale, maxZoomScale, type Size } from "./zoom-math"

type LayerState = "loading" | "loaded" | "failed"

/** True once `active` has stayed true for `ms` (spinners that never flash). */
function useDelayed(active: boolean, ms: number): boolean {
  const [shown, setShown] = React.useState(false)
  React.useEffect(() => {
    if (!active) return
    const timer = setTimeout(() => setShown(true), ms)
    return () => {
      clearTimeout(timer)
      setShown(false)
    }
  }, [active, ms])
  return active && shown
}

/** HEIC originals outside Safari: download, convert with heic-to, show as an object URL. */
function useConvertedOriginal(
  key: string,
  enabled: boolean
): { src: string | null; failed: boolean } {
  const [state, setState] = React.useState<{
    key: string
    src: string | null
    failed: boolean
  }>({ key, src: null, failed: false })
  React.useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    let created: string | null = null
    void (async () => {
      try {
        const blob = await (
          await mediaApi.original(key, controller.signal)
        ).blob()
        const jpeg = await heicToJpeg(blob)
        if (controller.signal.aborted) return
        created = URL.createObjectURL(jpeg)
        setState({ key, src: created, failed: false })
      } catch {
        if (!controller.signal.aborted)
          setState({ key, src: null, failed: true })
      }
    })()
    return () => {
      controller.abort()
      if (created) URL.revokeObjectURL(created)
    }
  }, [key, enabled])
  return state.key === key
    ? { src: state.src, failed: state.failed }
    : { src: null, failed: false }
}

/**
 * A photo: grid thumbnail at once, the 1920 px rendition over it, the original when zooming needs
 * more pixels than that. Pinch, wheel and double-tap zoom; at fit size the gestures navigate.
 */
export function ImageSlide({
  item,
  current,
  stage,
  insets,
  reducedMotion,
  concealed,
  events,
  handleRef,
}: SlideProps) {
  const t = useT()
  const sources = React.useMemo(() => imageSources(item), [item])
  const [aspect, setAspect] = React.useState(() => aspectOf(item))
  const surfaceRef = React.useRef<HTMLDivElement>(null)
  const targetRef = React.useRef<HTMLDivElement>(null)

  const [grid, setGrid] = React.useState<LayerState>(
    sources.grid ? "loading" : "failed"
  )
  const [view, setView] = React.useState<LayerState>(
    sources.view ? "loading" : "failed"
  )
  const [viewNatural, setViewNatural] = React.useState<Size | null>(null)
  const [wantOriginal, setWantOriginal] = React.useState(sources.view === null)
  const [original, setOriginal] = React.useState<LayerState>("loading")
  const [originalNatural, setOriginalNatural] = React.useState<Size | null>(
    null
  )

  const fit = containRect(aspect, stage)
  const fitSize = React.useMemo(
    () => ({ width: fit.width, height: fit.height }),
    [fit.width, fit.height]
  )
  // The original takes over when zooming asked for it, when the rendition is missing (404) or
  // broken, or when this screen needs more pixels than the rendition has even at fit.
  const needOriginal =
    wantOriginal ||
    view === "failed" ||
    (current &&
      viewNatural !== null &&
      needsOriginal({
        fit: fitSize,
        scale: 1,
        dpr: window.devicePixelRatio || 1,
        shown: viewNatural,
      }))
  const converted = useConvertedOriginal(
    item.key,
    needOriginal && sources.convert
  )
  const gridSrc = useMediaSrc(sources.grid)
  const viewSrc = useMediaSrc(sources.view)
  const originalSrc = useMediaSrc(
    needOriginal ? (sources.convert ? converted.src : sources.original) : null
  )

  const natural = React.useMemo<Size | null>(
    () =>
      originalNatural ??
      (item.media && item.media.w > 0
        ? { width: item.media.w, height: item.media.h }
        : null),
    [originalNatural, item.media]
  )
  const maxScale = maxZoomScale(fitSize, natural)
  const zoomLevel = React.useRef<number | null>(null)

  const controls = useZoomPan(targetRef, surfaceRef, {
    content: fitSize,
    viewport: stage,
    maxScale,
    natural,
    enabled: current,
    reducedMotion,
    onSwipeProgress: events.onSwipeProgress,
    onSwipe: events.onSwipe,
    onDismissProgress: events.onDismissProgress,
    onDismiss: events.onDismiss,
    onSwipeUp: events.onSwipeUp,
    onTap: events.onTap,
    onZoomChange: events.onZoomChange,
    onScale: (scale) => {
      if (
        !needOriginal &&
        needsOriginal({
          fit: fitSize,
          scale,
          dpr: window.devicePixelRatio || 1,
          shown: viewNatural,
        })
      ) {
        setWantOriginal(true)
      }
      const percent = natural
        ? Math.round((scale / actualSizeScale(fitSize, natural)) * 100)
        : null
      const shown = scale > 1.01 ? percent : null
      if (shown !== zoomLevel.current) {
        zoomLevel.current = shown
        events.onZoomLevel(shown)
      }
    },
  })

  // Back to fit when the slide leaves the screen or the stage changes size.
  React.useEffect(() => {
    if (!current) controls.reset(false)
  }, [current, controls])
  React.useEffect(() => {
    controls.reset(false)
  }, [stage.width, stage.height, controls])

  // The closing flight lands in a small tile: the 1920 px rendition is plenty and already decoded.
  const flightSrc =
    view === "loaded"
      ? viewSrc
      : needOriginal && original === "loaded"
        ? originalSrc
        : grid === "loaded"
          ? gridSrc
          : null
  React.useEffect(() => {
    if (!current) return
    handleRef({
      zoomIn: controls.zoomIn,
      zoomOut: controls.zoomOut,
      resetZoom: () => controls.reset(),
      flight: () => {
        const node = targetRef.current
        return node && flightSrc
          ? { rect: node.getBoundingClientRect(), src: flightSrc, aspect }
          : null
      },
    })
    return () => handleRef(null)
  }, [current, controls, flightSrc, aspect, handleRef])

  const learn = (image: HTMLImageElement) => {
    const { naturalWidth: w, naturalHeight: h } = image
    if (!(w > 0 && h > 0)) return { width: w, height: h }
    if (Math.abs(w / h - aspect) / aspect > 0.01) setAspect(w / h)
    return { width: w, height: h }
  }

  const failed =
    grid === "failed" &&
    view === "failed" &&
    needOriginal &&
    (original === "failed" || converted.failed)
  const nothingYet =
    grid !== "loaded" &&
    view !== "loaded" &&
    !(needOriginal && original === "loaded") &&
    !failed
  const showSpinner = useDelayed(current && nothingYet, 350)
  const showOriginalSpinner = useDelayed(
    current && needOriginal && original === "loading" && !failed && !nothingYet,
    500
  )

  return (
    <div
      ref={surfaceRef}
      className="dark absolute inset-0 touch-none overflow-hidden text-foreground select-none"
      aria-hidden={!current}
    >
      {failed ? (
        <SlideMessage
          icon={ImageOffIcon}
          title={t("media.loadFailed")}
          description={t("media.loadFailedHint")}
          item={item}
        />
      ) : (
        <div
          ref={targetRef}
          className={cn(
            "absolute origin-center",
            !reducedMotion &&
              "transition-[left,top,width,height] duration-300 ease-out-strong"
          )}
          style={{
            left: fit.left,
            top: fit.top,
            width: fit.width,
            height: fit.height,
            visibility: concealed ? "hidden" : undefined,
          }}
        >
          {gridSrc ? (
            <img
              src={gridSrc}
              alt=""
              draggable={false}
              decoding="async"
              onLoad={(event) => {
                learn(event.currentTarget)
                if (item.etag)
                  learnAspect(
                    unquoteEtag(item.etag),
                    event.currentTarget.naturalWidth,
                    event.currentTarget.naturalHeight
                  )
                setGrid("loaded")
              }}
              onError={() => setGrid("failed")}
              className="absolute inset-0 size-full object-contain"
            />
          ) : null}
          {viewSrc ? (
            <img
              src={viewSrc}
              alt={item.name}
              draggable={false}
              decoding="async"
              onLoad={(event) => {
                setViewNatural(learn(event.currentTarget))
                setView("loaded")
              }}
              onError={() => setView("failed")}
              className={cn(
                "absolute inset-0 size-full object-contain transition-opacity duration-200 ease-out",
                view === "loaded" ? "opacity-100" : "opacity-0"
              )}
            />
          ) : null}
          {originalSrc ? (
            <img
              src={originalSrc}
              alt={viewSrc ? "" : item.name}
              draggable={false}
              decoding="async"
              onLoad={(event) => {
                setOriginalNatural(learn(event.currentTarget))
                setOriginal("loaded")
              }}
              onError={() => setOriginal("failed")}
              className={cn(
                "absolute inset-0 size-full object-contain transition-opacity duration-200 ease-out",
                original === "loaded" ? "opacity-100" : "opacity-0"
              )}
            />
          ) : null}
        </div>
      )}
      {showSpinner ? (
        <div className="absolute inset-0 flex items-center justify-center">
          <Spinner
            className="size-7 text-foreground/70"
            aria-label={t("common.loading")}
          />
        </div>
      ) : null}
      {showOriginalSpinner ? (
        <div
          className="pointer-events-none absolute left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-background/70 px-3 py-1.5 text-xs font-medium text-foreground/90 shadow-float backdrop-blur-md"
          style={{ bottom: insets.bottom + 12 }}
        >
          <Spinner className="size-3.5" aria-hidden />
          {sources.convert
            ? t("media.heicConverting")
            : t("media.loadingOriginal")}
        </div>
      ) : null}
    </div>
  )
}
