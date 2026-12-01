import type { McpToolAnnotations } from "@shared/api"

import { Badge } from "@/components/ui/badge"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { useT, type MessageKey } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { toolBadges, type ToolBadge } from "../tool-meta"

const BADGE: Record<
  ToolBadge,
  { label: MessageKey; hint: MessageKey; className: string }
> = {
  readOnly: {
    label: "playground.readOnly",
    hint: "playground.readOnlyHint",
    className: "bg-success/12 text-success",
  },
  destructive: {
    label: "playground.destructive",
    hint: "playground.destructiveHint",
    className: "bg-destructive/10 text-destructive dark:bg-destructive/20",
  },
  writes: {
    label: "playground.writes",
    hint: "playground.writesHint",
    className: "bg-warning/15 text-warning",
  },
  idempotent: {
    label: "playground.idempotent",
    hint: "playground.idempotentHint",
    className: "bg-muted text-muted-foreground",
  },
  openWorld: {
    label: "playground.openWorld",
    hint: "playground.openWorldHint",
    className: "bg-brand-soft text-brand-strong",
  },
}

/** Annotation badges; `primaryOnly` shows just read-only / writes / destructive (tool list rows). */
export function ToolBadges({
  annotations,
  primaryOnly = false,
  withHints = false,
  className,
}: {
  annotations: Partial<McpToolAnnotations> | undefined
  primaryOnly?: boolean
  /** Explain each badge in a tooltip (detail header). */
  withHints?: boolean
  className?: string
}) {
  const t = useT()
  return (
    <span className={cn("flex flex-wrap items-center gap-1", className)}>
      {toolBadges(annotations, primaryOnly).map((kind) => {
        const meta = BADGE[kind]
        const badge = (
          <Badge
            key={kind}
            data-badge={kind}
            variant="secondary"
            className={cn(
              "rounded-full px-1.5 text-[0.6875rem]",
              meta.className
            )}
          >
            {t(meta.label)}
          </Badge>
        )
        if (!withHints) return badge
        return (
          <Tooltip key={kind}>
            <TooltipTrigger
              render={
                <span
                  tabIndex={0}
                  className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                />
              }
            >
              {badge}
            </TooltipTrigger>
            <TooltipContent>{t(meta.hint)}</TooltipContent>
          </Tooltip>
        )
      })}
    </span>
  )
}
