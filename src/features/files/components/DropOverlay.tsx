import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { CloudUploadIcon } from "lucide-react"

import { useT } from "@/lib/i18n"
import { basename } from "@/lib/paths"

/** Shown while files from the operating system hover the window; never intercepts the drop. */
export function DropOverlay({ active, folder }: { active: boolean; folder: string }) {
  const t = useT()
  const reduceMotion = useReducedMotion()
  return (
    <AnimatePresence>
      {active ? (
        <motion.div
          key="drop-overlay"
          aria-hidden
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="pointer-events-none fixed inset-0 z-[60] p-3 md:p-4"
        >
          <div className="absolute inset-0 bg-background/45 backdrop-blur-[2px]" />
          <div className="relative flex size-full items-center justify-center rounded-[2rem] border-2 border-dashed border-brand/70 bg-brand-soft/40">
            <motion.div
              initial={reduceMotion ? false : { y: 10, scale: 0.96 }}
              animate={{ y: 0, scale: 1 }}
              transition={{ type: "spring", stiffness: 420, damping: 30 }}
              className="flex flex-col items-center gap-3 rounded-[1.75rem] bg-popover px-10 py-8 text-center shadow-float ring-1 ring-foreground/[0.06]"
            >
              <span className="flex size-14 items-center justify-center rounded-2xl bg-brand text-brand-foreground shadow-[0_8px_24px_-6px_var(--brand)]">
                <CloudUploadIcon className="size-7" />
              </span>
              <div className="space-y-1">
                <p className="text-lg font-semibold tracking-tight">{t("files.dropTitle")}</p>
                <p className="text-sm text-muted-foreground">
                  {t("files.dropDestination", { folder: folder ? basename(folder) : t("files.root") })}
                </p>
              </div>
              <p className="text-xs text-muted-foreground">{t("files.dropHint")}</p>
            </motion.div>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}
