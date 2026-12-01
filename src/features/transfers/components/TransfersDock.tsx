import * as React from "react"
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronUpIcon,
  CircleAlertIcon,
} from "lucide-react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"

import { useLocale, useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { setTransfersPanelOpen, useTransfersState } from "../transfers"
import { ProgressRing } from "./ProgressRing"
import { summaryText, TransfersPanel } from "./TransfersPanel"

const SPRING = {
  type: "spring",
  stiffness: 520,
  damping: 40,
  mass: 0.8,
} as const

/**
 * Desktop: the transfers card at the bottom right. It opens by itself when a batch starts (no need
 * to find the top-bar ring) and stays until closed; toasts and the selection bar make room for it
 * through `--transfers-dock-h` / `--transfers-dock-bottom` (index.css).
 */
export function TransfersDock() {
  const t = useT()
  const open = useTransfersState((state) => state.panelOpen)
  const total = useTransfersState((state) => state.summary.total ?? 0)
  const reduceMotion = useReducedMotion()
  const visible = open && total > 0

  const measure = React.useCallback((node: HTMLDivElement | null) => {
    const root = document.documentElement
    if (!node) {
      root.style.removeProperty("--transfers-dock-h")
      return
    }
    const update = () =>
      root.style.setProperty("--transfers-dock-h", `${node.offsetHeight}px`)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => {
      observer.disconnect()
      root.style.removeProperty("--transfers-dock-h")
    }
  }, [])

  return (
    <AnimatePresence>
      {visible ? (
        <motion.section
          key="transfers-dock"
          ref={measure}
          data-transfers-dock
          aria-label={t("transfers.transfers")}
          initial={
            reduceMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.98 }
          }
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={
            reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }
          }
          transition={SPRING}
          className="fixed right-4 bottom-[var(--transfers-dock-bottom)] z-40 w-[25.5rem] max-w-[calc(100vw-2rem)] origin-bottom-right overflow-hidden rounded-3xl bg-popover text-popover-foreground shadow-float ring-1 ring-foreground/[0.07] transition-[bottom] duration-300 ease-out-strong dark:ring-foreground/[0.12]"
        >
          <TransfersPanel variant="dock" />
        </motion.section>
      ) : null}
    </AnimatePresence>
  )
}

/**
 * Phones: a slim bar above the tab bar while something moves or failed; tapping it opens the
 * transfers sheet. Hidden while the selection bar uses the same spot (index.css).
 */
export function TransfersMiniBar() {
  const t = useT()
  const locale = useLocale()
  const summary = useTransfersState((state) => state.summary)
  const sheetOpen = useTransfersState((state) => state.panelOpen)
  const reduceMotion = useReducedMotion()
  const visible = !sheetOpen && (summary.pending > 0 || summary.failed > 0)
  const percent =
    summary.pending > 0 && summary.progress !== null
      ? Math.round(summary.progress * 100)
      : null
  const Arrow = (summary.uploading ?? 0) > 0 ? ArrowUpIcon : ArrowDownIcon

  return (
    <AnimatePresence>
      {visible ? (
        <motion.button
          key="transfers-minibar"
          type="button"
          data-transfers-minibar
          onClick={() => setTransfersPanelOpen(true)}
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
          transition={SPRING}
          className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 flex items-center gap-3 rounded-2xl bg-popover px-3 py-2.5 text-left text-popover-foreground shadow-float ring-1 ring-foreground/[0.07] md:hidden dark:ring-foreground/[0.12]"
        >
          {summary.pending > 0 ? (
            <ProgressRing value={summary.progress} size={28} stroke={2.5}>
              <Arrow className="size-3.5" strokeWidth={2.25} />
            </ProgressRing>
          ) : (
            <CircleAlertIcon className="size-6 shrink-0 text-destructive" />
          )}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">
              {summaryText(summary, t, locale)}
            </span>
            {percent !== null ? (
              <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-foreground/[0.07]">
                <span
                  className={cn(
                    "block h-full rounded-full bg-brand transition-[width] duration-500 ease-out-strong motion-reduce:transition-none"
                  )}
                  style={{ width: `${Math.max(2, percent)}%` }}
                />
              </span>
            ) : null}
          </span>
          {percent !== null ? (
            <span className="numeric text-xs text-muted-foreground">
              {percent}%
            </span>
          ) : null}
          <ChevronUpIcon className="size-4 shrink-0 text-muted-foreground" />
        </motion.button>
      ) : null}
    </AnimatePresence>
  )
}
