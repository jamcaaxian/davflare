import { useQuery } from "@tanstack/react-query"

import { Skeleton } from "@/components/ui/skeleton"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { usageQueryOptions } from "@/lib/config"
import { formatBytes, formatNumber, formatRelativeTime } from "@/lib/format"
import { useLocale, useT } from "@/lib/i18n"

/** R2's free allowance; there is no hard quota, so the bar shows progress through it. */
const FREE_TIER_BYTES = 10 * 1024 ** 3

export function StorageMeter() {
  const t = useT()
  const locale = useLocale()
  const usage = useQuery(usageQueryOptions())

  if (usage.isError) return null

  const bytes = usage.data?.bytes ?? 0
  const ratio = Math.min(1, bytes / FREE_TIER_BYTES)

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div
            className="mx-2 rounded-2xl px-1.5 py-2 group-data-[collapsible=icon]:hidden"
            tabIndex={0}
          />
        }
      >
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <span className="font-medium text-sidebar-foreground/80">
            {t("shell.storage")}
          </span>
          {usage.data ? (
            <span className="numeric text-muted-foreground">
              {formatBytes(bytes, locale)}
            </span>
          ) : (
            <Skeleton className="h-3 w-12 rounded-full" />
          )}
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-sidebar-accent">
          <div
            className="h-full rounded-full bg-brand transition-[width] duration-500 ease-out-strong"
            style={{ width: `${Math.max(usage.data ? 2 : 0, ratio * 100)}%` }}
          />
        </div>
        <div className="mt-1.5 numeric text-[0.6875rem] text-muted-foreground">
          {usage.data
            ? t("shell.storageObjects", {
                count: formatNumber(usage.data.objects, locale),
              })
            : " "}
        </div>
      </TooltipTrigger>
      <TooltipContent side="right" className="max-w-56 text-pretty">
        {t("shell.storageFreeTier")}
        {usage.data?.updatedAt ? (
          <span className="mt-1 block opacity-70">
            {t("shell.storageUpdated", {
              time: formatRelativeTime(usage.data.updatedAt, locale),
            })}
          </span>
        ) : null}
      </TooltipContent>
    </Tooltip>
  )
}
