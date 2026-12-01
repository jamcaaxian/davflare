import * as React from "react"
import { cn } from "@/lib/utils"

/** Davflare mark: a cloud with a flare, on a warm squircle. */
export function LogoMark({ className, ...props }: React.ComponentProps<"svg">) {
  const id = React.useId()
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      className={cn("size-8 shrink-0", className)}
      {...props}
    >
      <defs>
        <linearGradient
          id={`${id}-fill`}
          x1="4"
          y1="2"
          x2="28"
          y2="30"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="oklch(0.79 0.16 66)" />
          <stop offset="0.55" stopColor="oklch(0.69 0.19 48)" />
          <stop offset="1" stopColor="oklch(0.6 0.2 36)" />
        </linearGradient>
        <linearGradient
          id={`${id}-shine`}
          x1="16"
          y1="0"
          x2="16"
          y2="16"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="white" stopOpacity="0.35" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${id}-fill)`} />
      <rect width="32" height="16" rx="9" fill={`url(#${id}-shine)`} />
      <path
        d="M10.4 23h11.2a4.7 4.7 0 0 0 .6-9.36 6.3 6.3 0 0 0-12.06 1.48A3.97 3.97 0 0 0 10.4 23Z"
        fill="white"
      />
      <path
        d="m23.6 5.6.74 1.66 1.66.74-1.66.74-.74 1.66-.74-1.66L21.2 8l1.66-.74.74-1.66Z"
        fill="white"
        fillOpacity="0.92"
      />
    </svg>
  )
}

export function Logo({
  className,
  compact = false,
}: {
  className?: string
  compact?: boolean
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark className="size-7 drop-shadow-[0_1px_1px_oklch(0.4_0.12_45/0.25)]" />
      {compact ? null : (
        <span className="text-[0.9375rem] font-semibold tracking-tight">
          Davflare
        </span>
      )}
    </span>
  )
}
