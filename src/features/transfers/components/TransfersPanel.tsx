import * as React from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
import {
  ArrowDownUpIcon,
  ChevronDownIcon,
  EllipsisIcon,
  PauseIcon,
  PlayIcon,
  RotateCwIcon,
  Trash2Icon,
  XCircleIcon,
  XIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { useLocale, useT, type Locale, type Translate } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import type { TransferStatus, TransferSummary } from "../engine/types"
import { formatDuration } from "../format"
import {
  setTransfersPanelOpen,
  toggleTransfersCollapsed,
  transferEngine,
  transfersStore,
  useTransfersState,
} from "../transfers"
import { ROW_HEIGHT, TransferRow } from "./TransferRow"

const GROUP: Record<TransferStatus, number> = {
  failed: 0,
  running: 1,
  queued: 2,
  paused: 3,
  completed: 4,
  canceled: 4,
}

/** Status line under the title: what is happening, and for how long. */
export function summaryText(
  summary: TransferSummary,
  t: Translate,
  locale: Locale
): string {
  if (summary.pending > 0) {
    const parts: string[] = []
    if (summary.uploading)
      parts.push(t("transfers.summaryUploading", { count: summary.uploading }))
    if (summary.downloading)
      parts.push(
        t("transfers.summaryDownloading", { count: summary.downloading })
      )
    if (summary.eta)
      parts.push(
        t("transfers.summaryEta", { time: formatDuration(summary.eta, locale) })
      )
    return parts.join(" · ")
  }
  if (summary.failed)
    return t("transfers.summaryFailed", { count: summary.failed })
  if (summary.paused)
    return t("transfers.summaryPaused", { count: summary.paused })
  if (summary.total) return t("transfers.summaryDone")
  return t("transfers.summaryEmpty")
}

/**
 * Sorted ids: needs attention first (failed), then what is moving, waiting, paused, and finished
 * work last (newest first). Recomputed only when an id or a status changes, not on progress.
 */
function useSortedIds(): string[] {
  const signature = useTransfersState((state) =>
    state.order.map((id) => `${id}:${state.tasks[id]?.status ?? ""}`).join("|")
  )
  return React.useMemo(() => {
    void signature
    const { order, tasks } = transfersStore.getState()
    return order
      .filter((id) => tasks[id])
      .sort((a, b) => {
        const x = tasks[a]
        const y = tasks[b]
        const group = GROUP[x.status] - GROUP[y.status]
        if (group !== 0) return group
        if (GROUP[x.status] === 4)
          return (y.finishedAt ?? 0) - (x.finishedAt ?? 0)
        return x.createdAt - y.createdAt
      })
  }, [signature])
}

function HeaderButton({
  label,
  onClick,
  children,
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            onClick={onClick}
            className="text-muted-foreground"
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/**
 * `dock`: the floating card on desktop (closable); `sheet`: the phone drawer; `popover`: anchored to
 * a trigger.
 */
export function TransfersPanel({
  variant = "popover",
}: {
  variant?: "popover" | "sheet" | "dock"
}) {
  const t = useT()
  const locale = useLocale()
  const summary = useTransfersState((state) => state.summary)
  const collapsed = useTransfersState((state) => state.collapsed)
  const ids = useSortedIds()
  const scroller = React.useRef<HTMLDivElement>(null)

  const virtualizer = useVirtualizer({
    count: collapsed ? 0 : ids.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 6,
    getItemKey: (index) => ids[index],
  })

  const unfinished = summary.pending + (summary.paused ?? 0) + summary.failed
  const finished = (summary.total ?? 0) > unfinished
  const hasWork = summary.pending > 0 || (summary.paused ?? 0) > 0
  const showProgress = summary.pending > 0 && summary.progress !== null

  return (
    <div className="flex min-h-0 flex-col" data-slot="transfers-panel">
      <div
        className={cn(
          "flex items-start gap-3 px-4 pt-3.5 pb-3",
          variant === "sheet" && "pt-2"
        )}
      >
        <div className="min-w-0 flex-1">
          <div className="text-[0.9375rem] font-semibold tracking-tight">
            {t("transfers.transfers")}
          </div>
          <div
            className="mt-0.5 truncate numeric text-xs text-muted-foreground"
            aria-live="off"
          >
            {summaryText(summary, t, locale)}
          </div>
        </div>
        <div className="-mr-1.5 flex items-center gap-0.5">
          {summary.pending > 0 ? (
            <HeaderButton
              label={t("transfers.pauseAll")}
              onClick={() => transferEngine.pauseAll()}
            >
              <PauseIcon />
            </HeaderButton>
          ) : (summary.paused ?? 0) > 0 ? (
            <HeaderButton
              label={t("transfers.resumeAll")}
              onClick={() => transferEngine.resumeAll()}
            >
              <PlayIcon />
            </HeaderButton>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("transfers.more")}
                  className="text-muted-foreground"
                />
              }
            >
              <EllipsisIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem
                disabled={summary.failed === 0}
                onClick={() => transferEngine.retryFailed()}
              >
                <RotateCwIcon />
                {t("transfers.retryFailed")}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!finished}
                onClick={() => transferEngine.clearFinished()}
              >
                <Trash2Icon />
                {t("transfers.clearFinished")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                disabled={!hasWork}
                onClick={() => transferEngine.cancelAll()}
              >
                <XCircleIcon />
                {t("transfers.cancelAll")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <HeaderButton
            label={collapsed ? t("transfers.expand") : t("transfers.collapse")}
            onClick={toggleTransfersCollapsed}
          >
            <ChevronDownIcon
              className={cn(
                "transition-transform duration-200 ease-out-strong",
                collapsed && "-rotate-180"
              )}
            />
          </HeaderButton>
          {variant === "dock" ? (
            <HeaderButton
              label={t("transfers.close")}
              onClick={() => setTransfersPanelOpen(false)}
            >
              <XIcon />
            </HeaderButton>
          ) : null}
        </div>
      </div>

      {showProgress ? (
        <div className="px-4 pb-3">
          <div className="h-1 overflow-hidden rounded-full bg-foreground/[0.07]">
            <div
              className="h-full rounded-full bg-brand transition-[width] duration-500 ease-out-strong motion-reduce:transition-none"
              style={{
                width: `${Math.max(2, (summary.progress ?? 0) * 100)}%`,
              }}
            />
          </div>
        </div>
      ) : null}

      {collapsed ? null : ids.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-6 pt-4 pb-8 text-center">
          <span className="flex size-10 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
            <ArrowDownUpIcon className="size-5" />
          </span>
          <div className="text-sm font-medium">
            {t("transfers.summaryEmpty")}
          </div>
          <div className="text-xs text-muted-foreground">
            {t("transfers.summaryEmptyHint")}
          </div>
        </div>
      ) : (
        <div
          ref={scroller}
          role="list"
          aria-label={t("transfers.transfers")}
          className={cn(
            "overflow-y-auto overscroll-contain border-t border-border/60 px-1.5 py-1.5",
            variant === "sheet"
              ? "max-h-[62dvh]"
              : variant === "dock"
                ? "max-h-[min(20rem,42vh)]"
                : "max-h-[min(26.5rem,58vh)]"
          )}
        >
          <div
            style={{ height: virtualizer.getTotalSize(), position: "relative" }}
          >
            {virtualizer.getVirtualItems().map((item) => (
              <div
                key={item.key}
                className="absolute inset-x-0 top-0"
                style={{
                  height: item.size,
                  transform: `translateY(${item.start}px)`,
                }}
              >
                <TransferRow id={ids[item.index]} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
