import * as React from "react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { CheckIcon, CopyIcon, EllipsisIcon, XIcon } from "lucide-react"
import { toast } from "sonner"
import type { ListItem } from "@shared/api"

import {
  FileActionMenuItems,
  runFileAction,
} from "@/components/file-action-menu"
import { Button } from "@/components/ui/button"
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { FileThumbnail } from "@/features/media"
import {
  fileActionLabel,
  useFileActions,
  type FileActionContext,
} from "@/lib/file-actions"
import { fileKind } from "@/lib/file-kind"
import { formatBytes, formatDateTime } from "@/lib/format"
import { useLocale, useT } from "@/lib/i18n"
import { parentKey } from "@/lib/paths"
import { cn } from "@/lib/utils"

import { useFolderCount } from "../hooks/use-folder-counts"
import { useMediaQuery } from "../hooks/use-media-query"
import { modifiedAt } from "../sort"
import { useInspector } from "../model/stores"
import { FileIcon, FolderGlyph, KIND_LABELS } from "./FileIcon"

/** Details for the selection: one item in depth, several as a summary. */
export function InspectorContent({
  items,
  onClose,
  className,
}: {
  items: readonly ListItem[]
  onClose?: () => void
  className?: string
}) {
  const t = useT()
  return (
    <div className={cn("flex h-full min-h-0 flex-col", className)}>
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 px-4">
        <h2 className="text-[0.8125rem] font-semibold tracking-tight text-muted-foreground">
          {t("files.details")}
        </h2>
        {onClose ? (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label={t("files.closeDetails")}
          >
            <XIcon />
          </Button>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6">
        {items.length === 0 ? (
          <NothingSelected />
        ) : items.length === 1 ? (
          <SingleItem item={items[0]} />
        ) : (
          <ManyItems items={items} />
        )}
      </div>
    </div>
  )
}

function NothingSelected() {
  const t = useT()
  return (
    <div className="flex flex-col items-center px-4 pt-16 text-center">
      <FolderGlyph className="w-14 opacity-80" />
      <p className="mt-4 text-sm font-medium">{t("files.noSelectionTitle")}</p>
      <p className="mt-1 text-[0.8125rem] text-pretty text-muted-foreground">
        {t("files.noSelectionHint")}
      </p>
    </div>
  )
}

function SingleItem({ item }: { item: ListItem }) {
  const t = useT()
  const locale = useLocale()
  const kind = fileKind(item)
  const count = useFolderCount(item.key, item.isDir)
  const modified = modifiedAt(item)
  const where = parentKey(item.key)

  return (
    <div className="space-y-5">
      <div className="relative aspect-[4/3] overflow-hidden rounded-3xl bg-tile shadow-card ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.08]">
        {item.isDir ? (
          <div className="flex size-full items-center justify-center">
            <FolderGlyph className="w-[38%] drop-shadow-[0_10px_18px_oklch(0.45_0.12_248/0.22)]" />
          </div>
        ) : (
          <FileThumbnail
            item={item}
            size="view"
            className="size-full object-contain"
            fallback={<FileIcon item={item} variant="tile" />}
          />
        )}
      </div>

      <div className="space-y-1">
        <p className="text-[0.9375rem] leading-snug font-semibold tracking-tight break-words">
          {item.name}
        </p>
        <p className="text-[0.8125rem] text-muted-foreground">
          {t(KIND_LABELS[kind])}
        </p>
      </div>

      <InspectorActions item={item} />

      <dl className="divide-y divide-border/60 rounded-3xl bg-surface px-4 text-[0.8125rem] ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.08]">
        {item.isDir ? (
          <Row label={t("files.contains")}>
            {count === undefined ? "—" : t("files.itemCount", { count })}
          </Row>
        ) : (
          <Row label={t("files.size")}>{formatBytes(item.size, locale)}</Row>
        )}
        {modified ? (
          <Row label={t("files.modified")}>
            {formatDateTime(modified, locale)}
          </Row>
        ) : null}
        {item.uploaded && item.mtime ? (
          <Row label={t("files.uploaded")}>
            {formatDateTime(item.uploaded, locale)}
          </Row>
        ) : null}
        <Row label={t("files.where")} copy={item.key}>
          <span className="break-all">
            {where ? `/${where}` : t("files.root")}
          </span>
        </Row>
        {item.contentType && !item.isDir ? (
          <Row label={t("files.contentType")}>{item.contentType}</Row>
        ) : null}
        {item.etag ? (
          <Row label={t("files.etag")} copy={item.etag.replace(/"/g, "")}>
            <span className="font-mono text-xs break-all">
              {item.etag.replace(/"/g, "")}
            </span>
          </Row>
        ) : null}
      </dl>
    </div>
  )
}

function ManyItems({ items }: { items: readonly ListItem[] }) {
  const t = useT()
  const locale = useLocale()
  const total = items.reduce(
    (sum, item) => sum + (item.isDir ? 0 : item.size),
    0
  )
  const folders = items.filter((item) => item.isDir).length
  const stack = items.slice(0, 3)
  return (
    <div className="space-y-5">
      <div className="relative flex aspect-[4/3] items-center justify-center rounded-3xl bg-surface">
        {stack.map((item, index) => (
          <div
            key={item.key}
            className="absolute size-[46%] overflow-hidden rounded-2xl bg-tile shadow-float ring-1 ring-foreground/[0.06]"
            style={{
              transform: `translateX(${(index - (stack.length - 1) / 2) * 22}%) rotate(${(index - (stack.length - 1) / 2) * 7}deg)`,
              zIndex: index,
            }}
          >
            <FileThumbnail
              item={item}
              size="grid"
              className="size-full object-cover"
              fallback={<FileIcon item={item} variant="tile" />}
            />
          </div>
        ))}
      </div>
      <div className="space-y-1">
        <p className="text-[0.9375rem] font-semibold tracking-tight">
          {t("files.selectedCount", { count: items.length })}
        </p>
        <p className="numeric text-[0.8125rem] text-muted-foreground">
          {t("files.summary", { folders, files: items.length - folders })}
        </p>
      </div>
      <dl className="rounded-3xl bg-surface px-4 text-[0.8125rem] ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.08]">
        <Row label={t("files.totalSize")}>{formatBytes(total, locale)}</Row>
      </dl>
    </div>
  )
}

function Row({
  label,
  copy,
  children,
}: {
  label: string
  copy?: string
  children: React.ReactNode
}) {
  const t = useT()
  const [copied, setCopied] = React.useState(false)
  return (
    <div className="group/row flex items-start gap-3 py-2.5">
      <dt className="w-[5.5rem] shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1 numeric">{children}</dd>
      {copy ? (
        <button
          type="button"
          aria-label={`${t("files.copyValue")} ${label}`}
          onClick={() => {
            void navigator.clipboard?.writeText(copy).then(() => {
              setCopied(true)
              toast.success(t("common.copied"))
              window.setTimeout(() => setCopied(false), 1500)
            })
          }}
          className="-my-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg text-muted-foreground opacity-0 transition-opacity outline-none group-hover/row:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/40 max-md:opacity-100"
        >
          {copied ? (
            <CheckIcon className="size-3.5" />
          ) : (
            <CopyIcon className="size-3.5" />
          )}
        </button>
      ) : null}
    </div>
  )
}

/** The item's own actions as round buttons (first four) plus an overflow menu. */
function InspectorActions({ item }: { item: ListItem }) {
  const t = useT()
  const ctx = React.useMemo<FileActionContext>(
    () => ({ folder: parentKey(item.key), items: [item], surface: "context" }),
    [item]
  )
  const actions = useFileActions(ctx).filter(
    (action) => action.id !== "files.info" && action.icon
  )
  const visible = actions.slice(0, 4)
  return (
    <div className="flex items-center gap-2">
      {visible.map((action) => {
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
                      : "secondary"
                  }
                  size="icon"
                  aria-label={label}
                  onClick={() => void runFileAction(action, ctx)}
                />
              }
            >
              <Icon />
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
          </Tooltip>
        )
      })}
      {actions.length > visible.length ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="secondary"
                size="icon"
                aria-label={t("files.itemActions")}
              />
            }
          >
            <EllipsisIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <FileActionMenuItems
              ctx={ctx}
              kind="dropdown"
              exclude={["files.info", ...visible.map((action) => action.id)]}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  )
}

/** Details as a bottom sheet when no page docks the panel (phones, search, recent). */
export function InspectorDrawerHost() {
  const t = useT()
  const open = useInspector((state) => state.open)
  const docked = useInspector((state) => state.docked)
  const item = useInspector((state) => state.item)
  const setOpen = useInspector((state) => state.setOpen)
  if (docked || !item) return null
  return (
    <Drawer open={open} onOpenChange={setOpen} showSwipeHandle>
      <DrawerContent className="max-h-[88svh]">
        <DrawerTitle className="sr-only">{t("files.details")}</DrawerTitle>
        <InspectorContent
          items={[item]}
          onClose={() => setOpen(false)}
          className="max-h-[80svh]"
        />
      </DrawerContent>
    </Drawer>
  )
}

/** Wide screens dock details beside the browser; narrower ones use the drawer host. */
export const DOCK_QUERY = "(min-width: 1024px)"

/** The browser's docked details column: follows the selection, toggled with ⌘I or the toolbar. */
export function InspectorDock({ items }: { items: readonly ListItem[] }) {
  const t = useT()
  const reduceMotion = useReducedMotion()
  const wide = useMediaQuery(DOCK_QUERY)
  const open = useInspector((state) => state.open)
  const setOpen = useInspector((state) => state.setOpen)
  const setDocked = useInspector((state) => state.setDocked)

  React.useEffect(() => {
    if (!wide) return
    setDocked(true)
    return () => setDocked(false)
  }, [wide, setDocked])

  if (!wide || !open) return null
  return (
    <aside
      aria-label={t("files.details")}
      data-no-marquee
      className="sticky top-0 h-[calc(100svh-4.75rem)] w-[21rem] shrink-0 py-3 pr-3"
    >
      <AnimatePresence initial>
        <motion.div
          key="inspector"
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, x: 12 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ type: "spring", stiffness: 460, damping: 38 }}
          className="h-full overflow-hidden rounded-[1.75rem] bg-surface shadow-card ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.08]"
        >
          <InspectorContent items={items} onClose={() => setOpen(false)} />
        </motion.div>
      </AnimatePresence>
    </aside>
  )
}
