import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { CheckCheckIcon, EllipsisIcon, XIcon } from "lucide-react"

import {
  FileActionMenuItems,
  runFileAction,
} from "@/components/file-action-menu"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Separator } from "@/components/ui/separator"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import {
  fileActionLabel,
  useFileActions,
  type FileActionContext,
} from "@/lib/file-actions"
import { useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

const MAX_BUTTONS = 4

/**
 * Floating bar for the selection: count, the main actions as buttons (primary first), the rest in
 * "More". Sticky at the bottom of the scroller, above the phone tab bar.
 */
export function SelectionBar({
  ctx,
  total,
  onClear,
  onSelectAll,
}: {
  ctx: FileActionContext
  total: number
  onClear: () => void
  onSelectAll: () => void
}) {
  const t = useT()
  const reduceMotion = useReducedMotion()
  const actions = useFileActions(ctx)
  // Primary actions win the button slots, but buttons keep registry order (destructive last).
  const ranked = [
    ...actions.filter((action) => action.primary),
    ...actions.filter((action) => !action.primary),
  ]
  const chosen = new Set(
    ranked.filter((action) => action.icon).slice(0, MAX_BUTTONS)
  )
  const buttons = actions.filter((action) => chosen.has(action))
  const rest = actions.filter((action) => !chosen.has(action))
  const count = ctx.items.length

  return (
    // Zero-height sticky anchor: the bar overflows upwards from it, so showing it never moves content.
    <div
      data-no-marquee
      className="pointer-events-none sticky bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-30 flex h-0 items-end justify-center px-4 md:bottom-6"
    >
      <AnimatePresence>
        {count > 0 ? (
          <motion.div
            key="selection-bar"
            data-selection-bar
            role="toolbar"
            aria-label={t("files.selectionActions")}
            initial={
              reduceMotion ? { opacity: 0 } : { opacity: 0, y: 18, scale: 0.97 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }
            }
            transition={{
              type: "spring",
              stiffness: 520,
              damping: 38,
              mass: 0.8,
            }}
            className="pointer-events-auto flex max-w-[calc(100vw-2rem)] items-center gap-1 rounded-full bg-popover p-1.5 text-popover-foreground shadow-float ring-1 ring-foreground/[0.07] dark:ring-foreground/[0.12]"
          >
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={onClear}
                    aria-label={t("files.clearSelection")}
                  />
                }
              >
                <XIcon />
              </TooltipTrigger>
              <TooltipContent>{t("files.clearSelection")}</TooltipContent>
            </Tooltip>
            <span
              className="min-w-0 truncate pr-1 pl-0.5 numeric text-sm font-medium"
              aria-live="polite"
            >
              {t("files.selectedCount", { count })}
            </span>
            {count < total ? (
              <Button
                variant="ghost"
                size="sm"
                className="hidden h-8 px-2.5 text-muted-foreground sm:inline-flex"
                onClick={onSelectAll}
              >
                <CheckCheckIcon data-icon="inline-start" />
                {t("files.selectAll")}
              </Button>
            ) : null}
            {buttons.length ? (
              <Separator
                orientation="vertical"
                className="mx-1 h-5 data-vertical:self-center"
              />
            ) : null}
            {buttons.map((action) => {
              const Icon = action.icon!
              const label = fileActionLabel(action, ctx, t)
              return (
                <Tooltip key={action.id}>
                  <TooltipTrigger
                    render={
                      <Button
                        variant={
                          action.variant === "destructive"
                            ? "destructive"
                            : "ghost"
                        }
                        size="sm"
                        aria-label={label}
                        className={cn(
                          "h-8 gap-1.5 px-2.5",
                          action.variant !== "destructive" && "hover:bg-muted"
                        )}
                        onClick={() => void runFileAction(action, ctx)}
                      />
                    }
                  >
                    <Icon />
                    <span className="hidden 2xl:inline">{label}</span>
                  </TooltipTrigger>
                  <TooltipContent className="2xl:hidden">
                    {label}
                  </TooltipContent>
                </Tooltip>
              )
            })}
            {rest.length ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("common.more")}
                    />
                  }
                >
                  <EllipsisIcon />
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  side="top"
                  sideOffset={10}
                  className="w-60"
                >
                  <FileActionMenuItems
                    ctx={ctx}
                    kind="dropdown"
                    exclude={buttons.map((action) => action.id)}
                  />
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}
