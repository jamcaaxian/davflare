import type * as React from "react"

import { cn } from "@/lib/utils"

/**
 * macOS-style settings blocks: a titled group of rows on a soft card, hairlines between rows.
 *
 *   <SettingsGroup title="Theme" description="…">
 *     <SettingsRow label="Appearance" hint="…" control={<SegmentedControl … />} />
 *   </SettingsGroup>
 */
export function SettingsGroup({
  title,
  description,
  children,
  className,
}: {
  title?: React.ReactNode
  description?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <section className={cn("space-y-3", className)}>
      {title || description ? (
        <header className="space-y-1 px-1">
          {title ? <h2 className="text-[0.9375rem] font-semibold tracking-tight">{title}</h2> : null}
          {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
        </header>
      ) : null}
      <div className="divide-y divide-border/70 overflow-hidden rounded-3xl bg-card shadow-card ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.07]">
        {children}
      </div>
    </section>
  )
}

export function SettingsRow({
  label,
  hint,
  control,
  children,
  className,
}: {
  label: React.ReactNode
  hint?: React.ReactNode
  /** Right-aligned control (stacks below on narrow screens). */
  control?: React.ReactNode
  /** Full-width content under the label. */
  children?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn("px-5 py-4", className)}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="min-w-0 space-y-0.5">
          <div className="text-sm font-medium">{label}</div>
          {hint ? <p className="text-[0.8125rem] text-pretty text-muted-foreground">{hint}</p> : null}
        </div>
        {control ? <div className="shrink-0">{control}</div> : null}
      </div>
      {children ? <div className="mt-4">{children}</div> : null}
    </div>
  )
}
