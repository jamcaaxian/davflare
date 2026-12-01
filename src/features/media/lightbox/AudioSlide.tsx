import * as React from "react"
import { basename, parentKey } from "@shared/paths"
import {
  AudioLinesIcon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  RotateCwIcon,
  Volume2Icon,
  VolumeXIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { useLocale, useT } from "@/lib/i18n"
import { formatBytes } from "@/lib/format"
import { fileUrl } from "@/lib/paths"
import { cn } from "@/lib/utils"

import { formatDuration } from "../components/PhotoGrid"
import { useMediaSrc } from "../lib/hooks"
import { play, togglePlayback } from "./playback"
import type { SlideProps } from "./types"
import { useZoomPan } from "./use-zoom-pan"

const RATES = [1, 1.25, 1.5, 2, 0.75] as const

function stem(name: string): string {
  const dot = name.lastIndexOf(".")
  return dot > 0 ? name.slice(0, dot) : name
}

/** A calm, large player: artwork tile, title, scrubber with buffered range, transport controls. */
export function AudioSlide({
  item,
  current,
  stage,
  insets,
  reducedMotion,
  events,
  handleRef,
}: SlideProps) {
  const t = useT()
  const locale = useLocale()
  const surfaceRef = React.useRef<HTMLDivElement>(null)
  const bodyRef = React.useRef<HTMLDivElement>(null)
  const audioRef = React.useRef<HTMLAudioElement>(null)
  const src = useMediaSrc(fileUrl(item.key))
  const [playing, setPlaying] = React.useState(false)
  const [time, setTime] = React.useState(0)
  const [duration, setDuration] = React.useState(
    item.media?.durationMs ? item.media.durationMs / 1000 : 0
  )
  const [buffered, setBuffered] = React.useState(0)
  const [rate, setRate] = React.useState<number>(1)
  const [muted, setMuted] = React.useState(false)
  const [scrubbing, setScrubbing] = React.useState<number | null>(null)

  useZoomPan(bodyRef, surfaceRef, {
    content: { width: stage.width, height: stage.height },
    viewport: stage,
    maxScale: 1,
    enabled: current,
    reducedMotion,
    onSwipeProgress: events.onSwipeProgress,
    onSwipe: events.onSwipe,
    onDismissProgress: events.onDismissProgress,
    onDismiss: events.onDismiss,
    onTap: () => undefined,
  })

  const toggle = React.useCallback(() => togglePlayback(audioRef.current), [])

  React.useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    if (current) play(audio)
    else audio.pause()
  }, [current, src])

  React.useEffect(() => {
    if (!current) return
    handleRef({ togglePlay: toggle })
    return () => handleRef(null)
  }, [current, handleRef, toggle])

  const seekBy = (seconds: number) => {
    const audio = audioRef.current
    if (!audio) return
    audio.currentTime = Math.min(
      Math.max(0, audio.currentTime + seconds),
      audio.duration || Infinity
    )
  }

  const shown = scrubbing ?? time
  const progress = duration > 0 ? Math.min(1, shown / duration) : 0
  const folder = parentKey(item.key)
  const subtitle = [
    folder ? basename(folder) : t("files.root"),
    formatBytes(item.size, locale),
  ].join(" · ")

  return (
    <div
      ref={surfaceRef}
      className="dark absolute inset-0 touch-none overflow-hidden text-foreground select-none"
      aria-hidden={!current}
    >
      <div
        ref={bodyRef}
        className="absolute inset-x-0 flex flex-col items-center justify-center px-6"
        style={{ top: insets.top, bottom: insets.bottom }}
      >
        <div className="flex w-full max-w-sm flex-col items-center">
          <div
            className={cn(
              "relative flex aspect-square w-[min(68vw,17rem)] items-center justify-center rounded-[2.25rem] bg-kind-audio/15 shadow-float ring-1 ring-foreground/10",
              !reducedMotion &&
                "transition-transform duration-500 ease-out-strong",
              playing ? "scale-100" : "scale-[0.92]"
            )}
          >
            <span className="absolute inset-0 rounded-[inherit] bg-gradient-to-br from-kind-audio/35 via-transparent to-kind-video/25" />
            <AudioLinesIcon
              className="relative size-[38%] text-kind-audio"
              strokeWidth={1.4}
            />
          </div>
          <div className="mt-8 w-full min-w-0 text-center">
            <p className="truncate text-lg font-semibold tracking-tight text-foreground">
              {stem(item.name)}
            </p>
            <p className="mt-1 truncate numeric text-sm text-muted-foreground">
              {subtitle}
            </p>
          </div>

          <div data-no-gesture className="mt-7 w-full">
            <div className="group/seek relative h-5">
              <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-foreground/15">
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-foreground/20"
                  style={{
                    width: `${(duration ? buffered / duration : 0) * 100}%`,
                  }}
                />
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-foreground"
                  style={{ width: `${progress * 100}%` }}
                />
              </div>
              <span
                aria-hidden
                className="pointer-events-none absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 scale-75 rounded-full bg-foreground opacity-0 shadow-card transition-[opacity,transform] duration-150 group-hover/seek:scale-100 group-hover/seek:opacity-100 group-has-focus-visible/seek:scale-100 group-has-focus-visible/seek:opacity-100"
                style={{ left: `${progress * 100}%` }}
              />
              <input
                type="range"
                min={0}
                max={duration || 0}
                step="any"
                value={shown}
                aria-label={t("media.seek")}
                aria-valuetext={`${formatDuration(shown * 1000)} / ${formatDuration(duration * 1000)}`}
                onChange={(event) =>
                  setScrubbing(Number(event.currentTarget.value))
                }
                onPointerUp={(event) => {
                  const audio = audioRef.current
                  if (audio)
                    audio.currentTime = Number(event.currentTarget.value)
                  setScrubbing(null)
                }}
                onKeyUp={(event) => {
                  const audio = audioRef.current
                  if (audio)
                    audio.currentTime = Number(event.currentTarget.value)
                  setScrubbing(null)
                }}
                className="absolute inset-0 size-full cursor-pointer opacity-0"
              />
            </div>
            <div className="mt-1.5 flex justify-between numeric text-xs font-medium text-muted-foreground">
              <span>{formatDuration(shown * 1000)}</span>
              <span>
                -{formatDuration(Math.max(0, duration - shown) * 1000)}
              </span>
            </div>

            <div className="mt-4 flex items-center justify-between">
              <Button
                variant="ghost"
                size="sm"
                className="w-12 rounded-full numeric text-[0.8125rem] text-muted-foreground"
                aria-label={t("media.speed")}
                onClick={() => {
                  const next =
                    RATES[
                      (RATES.indexOf(rate as (typeof RATES)[number]) + 1) %
                        RATES.length
                    ]!
                  setRate(next)
                  if (audioRef.current) audioRef.current.playbackRate = next
                }}
              >
                {rate}×
              </Button>
              <div className="flex items-center gap-3">
                <Button
                  variant="ghost"
                  size="icon-lg"
                  className="rounded-full"
                  aria-label={t("media.back15")}
                  onClick={() => seekBy(-15)}
                >
                  <RotateCcwIcon className="size-5" />
                </Button>
                <Button
                  size="icon-lg"
                  className="size-16 rounded-full shadow-float [&_svg:not([class*='size-'])]:size-7"
                  aria-label={playing ? t("media.pause") : t("media.play")}
                  onClick={toggle}
                >
                  {playing ? (
                    <PauseIcon className="fill-current" />
                  ) : (
                    <PlayIcon className="translate-x-0.5 fill-current" />
                  )}
                </Button>
                <Button
                  variant="ghost"
                  size="icon-lg"
                  className="rounded-full"
                  aria-label={t("media.forward15")}
                  onClick={() => seekBy(15)}
                >
                  <RotateCwIcon className="size-5" />
                </Button>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                className="w-12 rounded-full text-muted-foreground"
                aria-label={muted ? t("media.unmute") : t("media.mute")}
                aria-pressed={muted}
                onClick={() => {
                  const next = !muted
                  setMuted(next)
                  if (audioRef.current) audioRef.current.muted = next
                }}
              >
                {muted ? <VolumeXIcon /> : <Volume2Icon />}
              </Button>
            </div>
          </div>
        </div>
      </div>
      {src ? (
        <audio
          ref={audioRef}
          src={src}
          preload={current ? "auto" : "none"}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
          onDurationChange={(event) => {
            const value = event.currentTarget.duration
            if (Number.isFinite(value)) setDuration(value)
          }}
          onProgress={(event) => {
            const ranges = event.currentTarget.buffered
            if (ranges.length) setBuffered(ranges.end(ranges.length - 1))
          }}
        />
      ) : null}
    </div>
  )
}
