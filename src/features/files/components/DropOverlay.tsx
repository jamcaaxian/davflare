import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { ArrowUpIcon } from "lucide-react"

import { useT } from "@/lib/i18n"
import { basename } from "@/lib/paths"

import { useDragState } from "../model/drag"
import { FolderGlyph } from "./FileIcon"

/**
 * Shown while files from the operating system hover the window. It never intercepts the drop:
 * folder cards and crumbs underneath stay live, and the card names which folder will receive them.
 */
export function DropOverlay({
  active,
  folder,
}: {
  active: boolean
  folder: string
}) {
  const t = useT()
  const reduceMotion = useReducedMotion()
  const target = useDragState((state) => state.target)
  const destination = target ?? folder
  const name = destination ? basename(destination) : t("files.root")

  return (
    <AnimatePresence>
      {active ? (
        <motion.div
          key="drop-overlay"
          aria-hidden
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
          className="pointer-events-none fixed inset-0 z-[60] p-2.5 md:p-3"
        >
          <div className="absolute inset-0 bg-background/35" />
          <motion.div
            initial={reduceMotion ? false : { scale: 0.99 }}
            animate={{ scale: 1 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            className="relative flex size-full items-end justify-center rounded-[2rem] bg-brand/[0.05] p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] ring-2 ring-brand/60 ring-inset md:pb-8"
          >
            <motion.div
              initial={reduceMotion ? false : { y: 24, scale: 0.96 }}
              animate={{ y: 0, scale: 1 }}
              transition={{
                type: "spring",
                stiffness: 420,
                damping: 30,
                delay: 0.03,
              }}
              className="flex w-full max-w-md items-center gap-4 rounded-[1.75rem] bg-popover py-4 pr-6 pl-4 text-popover-foreground shadow-float ring-1 ring-foreground/[0.06]"
            >
              <div className="relative shrink-0">
                <FolderGlyph className="w-14 drop-shadow-[0_10px_16px_oklch(0.45_0.12_248/0.25)]" />
                <motion.span
                  animate={reduceMotion ? undefined : { y: [0, -3, 0] }}
                  transition={{
                    duration: 1.4,
                    repeat: Infinity,
                    ease: "easeInOut",
                  }}
                  className="absolute -top-1.5 -right-1.5 flex size-7 items-center justify-center rounded-full bg-brand text-brand-foreground shadow-[0_6px_16px_-4px_var(--brand)] ring-[3px] ring-popover"
                >
                  <ArrowUpIcon className="size-3.5" strokeWidth={2.75} />
                </motion.span>
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-base font-semibold tracking-tight">
                  {t("files.dropTitle")}
                </p>
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.p
                    key={destination}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.14 }}
                    className="truncate text-[0.8125rem] text-muted-foreground"
                  >
                    {t("files.dropDestination", { folder: name })}
                  </motion.p>
                </AnimatePresence>
                <p className="truncate text-xs text-muted-foreground/80">
                  {t("files.dropHint")}
                </p>
              </div>
            </motion.div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}
