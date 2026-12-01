import * as React from "react"
import { ToggleGroup as ToggleGroupPrimitive } from "@base-ui/react/toggle-group"
import { Toggle as TogglePrimitive } from "@base-ui/react/toggle"

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  icon?: React.ComponentType<{ className?: string }>
}

/**
 * Luma segmented control: a soft track with a raised thumb on the active option.
 * Icon-only options keep their label as tooltip + accessible name.
 */
export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  iconOnly = false,
  size = "default",
  className,
  "aria-label": ariaLabel,
}: {
  value: T
  onValueChange: (value: T) => void
  options: readonly SegmentedOption<T>[]
  iconOnly?: boolean
  size?: "sm" | "default"
  className?: string
  "aria-label"?: string
}) {
  return (
    <ToggleGroupPrimitive
      aria-label={ariaLabel}
      value={[value]}
      onValueChange={(next) => {
        const picked = next[0] as T | undefined
        if (picked) onValueChange(picked)
      }}
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full bg-muted p-0.5",
        className
      )}
    >
      {options.map((option) => {
        const Icon = option.icon
        const item = (
          <TogglePrimitive
            key={option.value}
            value={option.value}
            aria-label={iconOnly ? option.label : undefined}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 rounded-full font-medium text-muted-foreground outline-none select-none",
              "transition-[color,background-color,box-shadow] duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40",
              "data-[pressed]:bg-background data-[pressed]:text-foreground data-[pressed]:shadow-[0_1px_2px_oklch(0_0_0/0.08),0_0_0_0.5px_oklch(0_0_0/0.05)] dark:data-[pressed]:bg-accent",
              size === "sm"
                ? "h-6 px-2 text-xs [&_svg]:size-3.5"
                : "h-7 px-2.5 text-[0.8125rem] [&_svg]:size-4",
              iconOnly && (size === "sm" ? "w-7 px-0" : "w-8 px-0")
            )}
          >
            {Icon ? <Icon /> : null}
            {iconOnly ? null : option.label}
          </TogglePrimitive>
        )
        if (!iconOnly) return item
        return (
          <Tooltip key={option.value}>
            <TooltipTrigger render={item} />
            <TooltipContent>{option.label}</TooltipContent>
          </Tooltip>
        )
      })}
    </ToggleGroupPrimitive>
  )
}
