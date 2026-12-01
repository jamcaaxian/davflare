import * as React from "react"

import { useLocale, useT } from "@/lib/i18n"

import { monthLabel } from "./labels"
import {
  lastAtOrAbove,
  markAt,
  scrubberMarks,
  visibleYearLabels,
  type TimelineMonth,
} from "./timeline-layout"

const TRACK_INSET = 20

/**
 * Year/month rail on the right edge (pointer devices): years labelled, months as ticks, the
 * current position as a marker. Hover to see a month, click or drag to go there.
 */
export function Scrubber({
  months,
  height: contentHeight,
  scroller,
  scrollMargin,
}: {
  months: readonly TimelineMonth[]
  /** Timeline height. */
  height: number
  scroller: HTMLElement
  /** Timeline offset inside the scroller. */
  scrollMargin: number
}) {
  const t = useT()
  const locale = useLocale()
  const [viewport, setViewport] = React.useState(() => scroller.clientHeight)
  const [hover, setHover] = React.useState<number | null>(null)
  const [dragging, setDragging] = React.useState(false)
  const markerRef = React.useRef<HTMLDivElement>(null)
  const trackRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    const observer = new ResizeObserver(() =>
      setViewport(scroller.clientHeight)
    )
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [scroller])

  // Scroll range of the timeline itself (the page header above it is not part of the rail).
  const scrollable = Math.max(1, contentHeight - viewport)
  const track = Math.max(0, viewport - TRACK_INSET * 2)
  const marks = React.useMemo(
    () => scrubberMarks(months, scrollable),
    [months, scrollable]
  )
  const years = React.useMemo(
    () => visibleYearLabels(marks, track),
    [marks, track]
  )

  const railRef = React.useRef<HTMLDivElement>(null)
  const currentMonth = React.useCallback(
    () =>
      Math.max(0, lastAtOrAbove(months, scroller.scrollTop - scrollMargin + 1)),
    [months, scroller, scrollMargin]
  )

  // The position marker (and the slider value) follow scrolling without re-rendering.
  React.useEffect(() => {
    const update = () => {
      const marker = markerRef.current
      if (!marker) return
      const p = Math.min(
        1,
        Math.max(0, (scroller.scrollTop - scrollMargin) / scrollable)
      )
      marker.style.transform = `translateY(${p * track}px)`
      const rail = railRef.current
      const month = months[currentMonth()]
      if (rail && month) {
        rail.setAttribute("aria-valuenow", String(currentMonth()))
        rail.setAttribute("aria-valuetext", monthLabel(month.date, locale))
      }
    }
    update()
    scroller.addEventListener("scroll", update, { passive: true })
    return () => scroller.removeEventListener("scroll", update)
  }, [scroller, scrollMargin, scrollable, track, months, currentMonth, locale])

  const positionAt = (clientY: number) => {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect || rect.height === 0) return 0
    return Math.min(1, Math.max(0, (clientY - rect.top) / rect.height))
  }
  const scrollToPosition = (p: number, snap: boolean) => {
    const mark = snap ? markAt(marks, p, 5 / Math.max(1, track)) : undefined
    const y = mark ? mark.top : p * scrollable
    scroller.scrollTo({ top: scrollMargin + y, behavior: "instant" })
  }

  const hovered =
    hover !== null ? markAt(marks, hover, 5 / Math.max(1, track)) : undefined
  if (marks.length < 2 || track < 120) return null

  const goToMonth = (index: number) => {
    const month = months[Math.min(months.length - 1, Math.max(0, index))]
    if (month)
      scroller.scrollTo({ top: scrollMargin + month.top, behavior: "instant" })
  }

  return (
    <div
      ref={railRef}
      role="slider"
      tabIndex={0}
      aria-label={t("media.scrubber")}
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={months.length - 1}
      onKeyDown={(event) => {
        const index = currentMonth()
        const year = months[index]?.date.getFullYear()
        const keys: Record<string, () => number> = {
          ArrowDown: () => index + 1,
          ArrowUp: () =>
            scroller.scrollTop - scrollMargin > (months[index]?.top ?? 0) + 2
              ? index
              : index - 1,
          PageDown: () => {
            const next = months.findIndex(
              (month, i) => i > index && month.date.getFullYear() !== year
            )
            return next < 0 ? months.length - 1 : next
          },
          PageUp: () => {
            const first = months.findIndex(
              (month) => month.date.getFullYear() === year
            )
            return first < index
              ? first
              : Math.max(
                  0,
                  months.findIndex(
                    (month) =>
                      month.date.getFullYear() ===
                      (months[index - 1]?.date.getFullYear() ?? year)
                  )
                )
          },
          Home: () => 0,
          End: () => months.length - 1,
        }
        const next = keys[event.key]
        if (!next) return
        event.preventDefault()
        goToMonth(next())
      }}
      className="group/scrubber pointer-events-auto absolute top-0 right-0 w-12 touch-none rounded-full outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/40"
      style={{ height: viewport }}
      onPointerMove={(event) => {
        const p = positionAt(event.clientY)
        setHover(p)
        if (dragging) scrollToPosition(p, false)
      }}
      onPointerLeave={() => {
        if (!dragging) setHover(null)
      }}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        setDragging(true)
        scrollToPosition(positionAt(event.clientY), true)
      }}
      onPointerUp={(event) => {
        setDragging(false)
        if (!event.currentTarget.matches(":hover")) setHover(null)
      }}
    >
      <div
        ref={trackRef}
        className="absolute inset-x-0"
        style={{ top: TRACK_INSET, height: track }}
      >
        {/* Rail: a hairline on the right edge, month ticks on it while hovering. */}
        <span
          aria-hidden
          className="absolute inset-y-0 right-[9px] w-px bg-foreground/[0.08] transition-colors duration-200 group-hover/scrubber:bg-foreground/15"
        />
        {marks.map((mark) => (
          <span
            key={mark.key}
            aria-hidden
            className="absolute right-[8px] size-[3px] -translate-y-1/2 rounded-full bg-muted-foreground/50 opacity-0 transition-opacity duration-200 group-hover/scrubber:opacity-100"
            style={{ top: mark.position * track }}
          />
        ))}
        {years.map((mark) => (
          <span
            key={mark.key}
            aria-hidden
            className="absolute right-4 -translate-y-1/2 numeric text-[0.6875rem] leading-none font-semibold text-muted-foreground/80 transition-colors group-hover/scrubber:text-foreground/80"
            style={{ top: mark.position * track }}
          >
            {mark.date.getFullYear()}
          </span>
        ))}
        <div
          ref={markerRef}
          aria-hidden
          className="pointer-events-none absolute top-0 right-[7.5px] h-0"
        >
          <span className="absolute -top-2.5 right-0 h-5 w-[4px] rounded-full bg-foreground/70 shadow-[0_0_0_2px_var(--background)]" />
        </div>
        {hover !== null && hovered ? (
          <div
            aria-hidden
            className="pointer-events-none absolute right-0"
            style={{ top: hover * track }}
          >
            <span className="absolute right-[3px] -mt-px h-[2px] w-3.5 rounded-full bg-brand" />
            <span className="absolute top-0 right-12 -translate-y-1/2 rounded-full bg-popover px-3 py-1.5 numeric text-xs font-semibold whitespace-nowrap text-popover-foreground shadow-float ring-1 ring-foreground/[0.07]">
              {monthLabel(hovered.date, locale)}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  )
}
