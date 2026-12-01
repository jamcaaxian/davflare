import type * as React from "react"

import { cn } from "@/lib/utils"

import { useTransfersState } from "../transfers"

/**
 * Circular progress. `value` 0..1, or `null` for an indeterminate spinner arc. The track and the
 * indicator inherit `currentColor` classes: style with `text-*` on the indicator via `indicatorClassName`.
 */
export function ProgressRing({
  value,
  size = 28,
  stroke = 2.5,
  className,
  indicatorClassName,
  children,
}: {
  value: number | null
  size?: number
  stroke?: number
  className?: string
  indicatorClassName?: string
  children?: React.ReactNode
}) {
  const radius = (size - stroke) / 2
  const circumference = 2 * Math.PI * radius
  const clamped = value === null ? 0.28 : Math.min(1, Math.max(0, value))
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center",
        className
      )}
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        aria-hidden="true"
        // `size-full`: buttons force un-sized SVGs to `size-4`, which shrank the ring into the
        // top-left corner, off centre from the icon inside it.
        className={cn(
          "absolute inset-0 size-full -rotate-90",
          value === null && "animate-spin motion-reduce:animate-none"
        )}
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          className="stroke-foreground/10"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped)}
          className={cn(
            "stroke-brand transition-[stroke-dashoffset] duration-300 ease-out-strong motion-reduce:transition-none",
            indicatorClassName
          )}
        />
      </svg>
      {children}
    </span>
  )
}

/**
 * Upload progress around a round button (e.g. the phone tab bar's "+"): renders nothing while
 * idle. Place it inside a `relative` wrapper of the button; it draws just outside its edge.
 */
export function TransfersProgressRing({
  size = 56,
  className,
}: {
  size?: number
  className?: string
}) {
  const summary = useTransfersState((state) => state.summary)
  if (summary.pending === 0) return null
  return (
    <ProgressRing
      value={summary.progress}
      size={size}
      stroke={3}
      className={cn(
        "pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2",
        className
      )}
    />
  )
}
