import { ArrowDownIcon, ArrowUpIcon, CheckIcon, CircleAlertIcon, PauseIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { useIsMobile } from "@/hooks/use-mobile"
import { useLocale, useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import type { TransferSummary } from "../engine/types"
import { setTransfersPanelOpen, useTransfersState } from "../transfers"
import { ProgressRing } from "./ProgressRing"
import { summaryText, TransfersPanel } from "./TransfersPanel"

function Glyph({ summary }: { summary: TransferSummary }) {
  if (summary.pending > 0) {
    const Arrow = (summary.uploading ?? 0) > 0 ? ArrowUpIcon : ArrowDownIcon
    return (
      <>
        <ProgressRing value={summary.progress} size={24} stroke={2.25}>
          <Arrow className="size-3.5 text-foreground" strokeWidth={2.25} />
        </ProgressRing>
        {summary.pending > 1 ? (
          <span className="numeric absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[0.625rem] leading-none font-semibold text-brand-foreground ring-2 ring-background">
            {summary.pending > 99 ? "99+" : summary.pending}
          </span>
        ) : null}
      </>
    )
  }
  if (summary.failed > 0) return <CircleAlertIcon className="text-destructive" />
  if ((summary.paused ?? 0) > 0) return <PauseIcon />
  return <CheckIcon className="text-brand-strong" strokeWidth={2.5} />
}

/**
 * Top-bar transfer status: a progress ring while anything moves, a badge with the pending count,
 * and the panel (popover on desktop; the phone drawer lives in <TransfersHost/>). Hidden until the
 * first transfer of the session.
 */
export function TransfersIndicator() {
  const t = useT()
  const locale = useLocale()
  const summary = useTransfersState((state) => state.summary)
  const open = useTransfersState((state) => state.panelOpen)
  const isMobile = useIsMobile()

  if (!summary.total) return null

  const percent = summary.progress === null ? null : Math.round(summary.progress * 100)
  const status = [summaryText(summary, t, locale), percent === null ? null : `${percent}%`].filter(Boolean).join(" · ")
  const label = t("transfers.indicatorLabel", { status })
  const className = cn("relative", summary.pending > 0 ? "text-foreground" : "text-muted-foreground")

  if (isMobile) {
    return (
      <Button variant="ghost" size="icon-sm" aria-label={label} className={className} onClick={() => setTransfersPanelOpen(true)}>
        <Glyph summary={summary} />
      </Button>
    )
  }

  return (
    <Popover open={open} onOpenChange={(next) => setTransfersPanelOpen(next)}>
      <PopoverTrigger render={<Button variant="ghost" size="icon-sm" aria-label={label} className={className} />}>
        <Glyph summary={summary} />
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={10} className="w-[25.5rem] gap-0 overflow-hidden p-0">
        <TransfersPanel />
      </PopoverContent>
    </Popover>
  )
}
