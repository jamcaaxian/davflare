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
  actions,
  children,
  className,
}: {
  title?: React.ReactNode
  description?: React.ReactNode
  /** Right-aligned next to the title (e.g. "Add"). */
  actions?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <section className={cn("space-y-3", className)}>
      {title || description || actions ? (
        <header className="flex items-end justify-between gap-4 px-1">
          <div className="min-w-0 space-y-1">
            {title ? (
              <h2 className="text-[0.9375rem] font-semibold tracking-tight">
                {title}
              </h2>
            ) : null}
            {description ? (
              <p className="text-sm text-pretty text-muted-foreground">
                {description}
              </p>
            ) : null}
          </div>
          {actions ? (
            <div className="flex shrink-0 items-center gap-2">{actions}</div>
          ) : null}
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
  icon,
  children,
  className,
}: {
  label: React.ReactNode
  hint?: React.ReactNode
  /** Right-aligned control (stacks below on narrow screens). */
  control?: React.ReactNode
  /** Leading icon tile. */
  icon?: React.ReactNode
  /** Full-width content under the label. */
  children?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn("px-5 py-4", className)}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="flex min-w-0 items-start gap-3.5">
          {icon}
          <div className="min-w-0 space-y-0.5">
            <div className="text-sm font-medium">{label}</div>
            {hint ? (
              <div className="text-[0.8125rem] text-pretty text-muted-foreground">
                {hint}
              </div>
            ) : null}
          </div>
        </div>
        {control ? <div className="shrink-0">{control}</div> : null}
      </div>
      {children ? <div className="mt-4">{children}</div> : null}
    </div>
  )
}

/** Rounded icon tile (iOS Settings style); `tone` is a CSS colour token such as `--kind-image`. */
export function IconTile({
  icon: Icon,
  tone,
  size = "md",
  className,
}: {
  icon: React.ComponentType<{ className?: string }>
  tone: string
  size?: "sm" | "md" | "lg"
  className?: string
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center text-white shadow-[inset_0_1px_0_oklch(1_0_0/0.25)]",
        size === "sm" && "size-7 rounded-[0.6rem] [&_svg]:size-4",
        size === "md" && "size-9 rounded-xl [&_svg]:size-[1.125rem]",
        size === "lg" && "size-11 rounded-2xl [&_svg]:size-5",
        className
      )}
      style={{
        background: `linear-gradient(160deg, color-mix(in oklch, var(${tone}) 82%, white), var(${tone}))`,
      }}
    >
      <Icon />
    </span>
  )
}

/** Title (desktop only — mobile shows it as the page title), intro and actions of a section. */
export function SectionHeader({
  title,
  description,
  actions,
}: {
  title: string
  description?: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 space-y-1">
        <h2 className="hidden text-xl font-semibold tracking-tight md:block">
          {title}
        </h2>
        {description ? (
          <p className="max-w-prose text-sm text-pretty text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      ) : null}
    </div>
  )
}

/** Inline notice inside a section (warning / info). */
export function Callout({
  tone = "info",
  icon: Icon,
  children,
  action,
  className,
}: {
  tone?: "info" | "warning" | "danger"
  icon?: React.ComponentType<{ className?: string }>
  children: React.ReactNode
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div
      role={tone === "info" ? "note" : "status"}
      className={cn(
        "flex items-start gap-3 rounded-2xl px-4 py-3 text-sm",
        tone === "info" && "bg-muted/70 text-foreground",
        tone === "warning" && "bg-warning/12 text-foreground",
        tone === "danger" && "bg-destructive/10 text-destructive",
        className
      )}
    >
      {Icon ? (
        <Icon
          className={cn(
            "mt-0.5 size-4 shrink-0",
            tone === "warning" && "text-warning",
            tone === "info" && "text-muted-foreground"
          )}
        />
      ) : null}
      <div className="min-w-0 flex-1 text-pretty">{children}</div>
      {action ? <div className="-my-1 shrink-0">{action}</div> : null}
    </div>
  )
}
