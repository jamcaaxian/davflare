import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import type { ListItem } from "@shared/api"
import { unquoteEtag } from "@shared/api/thumbs"
import { parentKey } from "@shared/paths"
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  EllipsisIcon,
  InfoIcon,
  Share2Icon,
  Trash2Icon,
  XIcon,
} from "lucide-react"

import { FileActionMenuItems } from "@/components/file-action-menu"
import { Button } from "@/components/ui/button"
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
import {
  getRegisteredFileActions,
  resolveFileActions,
  type FileActionContext,
} from "@/lib/file-actions"
import { formatDate, formatNumber } from "@/lib/format"
import { intlLocale } from "@/lib/i18n/core"
import { useLocale, useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { exifToMeta } from "../lib/exif"
import { knownMedia, useAspectVersion } from "../lib/thumb-store"
import { headerQueryOptions } from "./header"

/** Registry actions the chrome already offers as buttons (or that make no sense inside the viewer). */
export const CHROME_ACTION_IDS = [
  "files.open",
  "files.info",
  "transfers.download",
  "files.trash",
  "shares.create",
] as const

export interface ChromeActions {
  onClose: () => void
  onInfo: () => void
  onShare: () => void
  onDownload: () => void
  onDelete: () => void
  onMenuOpenChange: (open: boolean) => void
}

/** Round, frosted icon button for the dark viewer chrome; desktop gets a tooltip. */
export function ChromeButton({
  label,
  shortcut,
  onClick,
  active,
  children,
  className,
  plain,
}: {
  label: string
  shortcut?: string
  onClick?: () => void
  active?: boolean
  children: React.ReactNode
  className?: string
  /** No glass background (phone toolbar). */
  plain?: boolean
}) {
  const button = (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "rounded-full text-foreground [&_svg:not([class*='size-'])]:size-[1.125rem]",
        plain
          ? "hover:bg-foreground/10"
          : "bg-background/45 ring-1 ring-foreground/10 backdrop-blur-xl hover:bg-background/70 dark:hover:bg-background/70",
        active &&
          "bg-foreground text-background ring-transparent hover:bg-foreground/90 dark:hover:bg-foreground/90",
        className
      )}
    >
      {children}
    </Button>
  )
  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent className="dark" side="bottom" sideOffset={8}>
        {label}
        {shortcut ? (
          <span className="ml-1.5 text-background/55">{shortcut}</span>
        ) : null}
      </TooltipContent>
    </Tooltip>
  )
}

function MoreMenu({
  item,
  onOpenChange,
  plain,
}: {
  item: ListItem
  onOpenChange: (open: boolean) => void
  plain?: boolean
}) {
  const t = useT()
  const ctx = React.useMemo<FileActionContext>(
    () => ({ folder: parentKey(item.key), items: [item], surface: "context" }),
    [item]
  )
  const available = resolveFileActions(getRegisteredFileActions(), ctx).filter(
    (action) => !(CHROME_ACTION_IDS as readonly string[]).includes(action.id)
  )
  if (available.length === 0) return null
  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("common.more")}
            className={cn(
              "rounded-full text-foreground [&_svg:not([class*='size-'])]:size-[1.125rem]",
              plain
                ? "hover:bg-foreground/10"
                : "bg-background/45 ring-1 ring-foreground/10 backdrop-blur-xl hover:bg-background/70 dark:hover:bg-background/70"
            )}
          />
        }
      >
        <EllipsisIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="dark w-60">
        <FileActionMenuItems
          ctx={ctx}
          kind="dropdown"
          exclude={CHROME_ACTION_IDS}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * When a photo was taken, from the photo index, from what this session's thumbnail pipeline
 * learned, or from the file header once the info panel read it.
 */
function useCaptureTime(item: ListItem): string | undefined {
  useAspectVersion()
  const header = useQuery({ ...headerQueryOptions(item), enabled: false })
  const etag = item.etag ? unquoteEtag(item.etag) : null
  return (
    item.media?.taken ??
    (etag ? knownMedia(etag)?.taken : undefined) ??
    exifToMeta(header.data?.exif ?? null).taken
  )
}

/** Name, position and when — the title block of the top bar. */
function Title({
  item,
  index,
  total,
  centered,
}: {
  item: ListItem
  index: number
  total: number
  centered?: boolean
}) {
  const t = useT()
  const locale = useLocale()
  const taken = useCaptureTime(item)
  const capture = taken ? new Date(taken.replace(/[+-]\d{2}:\d{2}$/, "")) : null
  const when =
    capture && !Number.isNaN(capture.getTime())
      ? new Intl.DateTimeFormat(intlLocale(locale), {
          year:
            capture.getFullYear() === new Date().getFullYear()
              ? undefined
              : "numeric",
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        }).format(capture)
      : formatDate(item.mtime ?? item.uploaded, locale)
  return (
    <div className={cn("min-w-0", centered && "text-center")}>
      <p className="truncate text-[0.9375rem] leading-tight font-semibold tracking-tight text-foreground">
        {item.name}
      </p>
      <p className="mt-0.5 truncate numeric text-xs text-foreground/60">
        {total > 1 ? (
          <span aria-label={t("media.position", { index: index + 1, total })}>
            {formatNumber(index + 1, locale)} / {formatNumber(total, locale)}
          </span>
        ) : null}
        {total > 1 && when ? " · " : null}
        {when}
      </p>
    </div>
  )
}

export function TopBar({
  item,
  index,
  total,
  compact,
  infoOpen,
  actions,
}: {
  item: ListItem
  index: number
  total: number
  compact: boolean
  infoOpen: boolean
  actions: ChromeActions
}) {
  const t = useT()
  const isMac =
    typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad/.test(navigator.platform)
  if (compact) {
    return (
      <div className="grid grid-cols-[2.75rem_1fr_2.75rem] items-center gap-2 px-2 pt-[max(env(safe-area-inset-top),0.5rem)] pb-2">
        <ChromeButton label={t("common.close")} onClick={actions.onClose} plain>
          <XIcon />
        </ChromeButton>
        <Title item={item} index={index} total={total} centered />
        <MoreMenu item={item} onOpenChange={actions.onMenuOpenChange} plain />
      </div>
    )
  }
  return (
    <div className="flex items-center gap-3 px-4 pt-4 pb-3">
      <ChromeButton
        label={t("common.close")}
        shortcut="Esc"
        onClick={actions.onClose}
      >
        <XIcon />
      </ChromeButton>
      <div className="mr-auto min-w-0 pl-1">
        <Title item={item} index={index} total={total} />
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <ChromeButton
          label={t("media.info")}
          shortcut="I"
          onClick={actions.onInfo}
          active={infoOpen}
        >
          <InfoIcon />
        </ChromeButton>
        <ChromeButton label={t("media.share")} onClick={actions.onShare}>
          <Share2Icon />
        </ChromeButton>
        <ChromeButton label={t("media.download")} onClick={actions.onDownload}>
          <DownloadIcon />
        </ChromeButton>
        <ChromeButton
          label={t("media.delete")}
          shortcut={isMac ? "⌘⌫" : "Del"}
          onClick={actions.onDelete}
        >
          <Trash2Icon />
        </ChromeButton>
        <MoreMenu item={item} onOpenChange={actions.onMenuOpenChange} />
      </div>
    </div>
  )
}

/** Phone toolbar under the filmstrip. */
export function BottomToolbar({
  infoOpen,
  actions,
}: {
  infoOpen: boolean
  actions: ChromeActions
}) {
  const t = useT()
  return (
    <div className="grid grid-cols-4 items-center justify-items-center px-4 pt-1 pb-[max(env(safe-area-inset-bottom),0.5rem)]">
      <ChromeButton label={t("media.share")} onClick={actions.onShare} plain>
        <Share2Icon />
      </ChromeButton>
      <ChromeButton
        label={t("media.info")}
        onClick={actions.onInfo}
        active={infoOpen}
        plain
      >
        <InfoIcon />
      </ChromeButton>
      <ChromeButton
        label={t("media.download")}
        onClick={actions.onDownload}
        plain
      >
        <DownloadIcon />
      </ChromeButton>
      <ChromeButton label={t("media.delete")} onClick={actions.onDelete} plain>
        <Trash2Icon />
      </ChromeButton>
    </div>
  )
}

/** Previous / next on the stage edges (pointer devices). */
export function NavArrows({
  canPrevious,
  canNext,
  onPrevious,
  onNext,
}: {
  canPrevious: boolean
  canNext: boolean
  onPrevious: () => void
  onNext: () => void
}) {
  const t = useT()
  return (
    <>
      {canPrevious ? (
        <div
          className="pointer-events-auto absolute top-1/2 left-4 -translate-y-1/2"
          data-chrome
        >
          <ChromeButton
            label={t("media.previous")}
            shortcut="←"
            onClick={onPrevious}
            className="size-11"
          >
            <ChevronLeftIcon className="size-5" />
          </ChromeButton>
        </div>
      ) : null}
      {canNext ? (
        <div
          className="pointer-events-auto absolute top-1/2 right-4 -translate-y-1/2"
          data-chrome
        >
          <ChromeButton
            label={t("media.next")}
            shortcut="→"
            onClick={onNext}
            className="size-11"
          >
            <ChevronRightIcon className="size-5" />
          </ChromeButton>
        </div>
      ) : null}
    </>
  )
}
