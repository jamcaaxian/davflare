import * as React from "react"
import { LoaderCircleIcon, Trash2Icon, Undo2Icon } from "lucide-react"
import type { TrashItem } from "@shared/api"

import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { FileIcon } from "@/features/files"
import { formatBytes } from "@/lib/format"
import { useLocale, useT } from "@/lib/i18n"
import { parentKey } from "@/lib/paths"
import { cn } from "@/lib/utils"

import { purgeIn } from "../lib/trash"

/** A deleted file or folder: what it was, where it lived, when it goes away, and restore / delete. */
export const TrashRow = React.memo(function TrashRow({
  item,
  now,
  retentionDays,
  restoring,
  onRestore,
  onDelete,
}: {
  item: TrashItem
  now: number
  retentionDays: number
  restoring: boolean
  onRestore: (item: TrashItem) => void
  onDelete: (item: TrashItem) => void
}) {
  const t = useT()
  const locale = useLocale()
  const purge = purgeIn(item.deletedAt, now, retentionDays)
  const folder = parentKey(item.originalKey)
  const purgeLabel =
    purge.kind === "never"
      ? null
      : purge.kind === "soon"
        ? t("trash.purgeSoon")
        : t("trash.purgeDays", { count: purge.days })

  return (
    <li
      data-testid="trash-row"
      data-pending={item.pending || undefined}
      className="group/row flex items-center gap-3.5 rounded-[1.25rem] py-2 pr-2 pl-2 transition-colors duration-150 hover-device:hover:bg-background"
    >
      <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-tile shadow-card ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.08]">
        <FileIcon
          item={{ name: item.name, isDir: item.isDir, contentType: undefined }}
          variant="tile"
        />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium" title={item.name}>
            {item.name}
          </span>
          {item.pending ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <span
                    className="inline-flex h-5 shrink-0 items-center gap-1 rounded-3xl bg-brand-soft px-2 text-[0.6875rem] font-medium text-brand-strong"
                    tabIndex={0}
                  >
                    <LoaderCircleIcon className="size-3" />
                    {t("trash.pending")}
                  </span>
                }
              />
              <TooltipContent className="max-w-64">
                {t("trash.pendingHint")}
              </TooltipContent>
            </Tooltip>
          ) : null}
        </div>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 numeric text-xs text-muted-foreground">
          <span className="max-w-full truncate">
            {t("trash.from", { path: folder || t("trash.fromRoot") })}
          </span>
          <span aria-hidden>·</span>
          <span>{formatBytes(item.size, locale)}</span>
          {purgeLabel ? (
            <>
              <span aria-hidden className="max-sm:hidden">
                ·
              </span>
              <span
                className={cn(
                  "max-sm:basis-full",
                  purge.kind === "soon" && "text-brand-strong"
                )}
              >
                {purgeLabel}
              </span>
            </>
          ) : null}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button
          variant="secondary"
          size="sm"
          disabled={restoring}
          onClick={() => onRestore(item)}
        >
          {restoring ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <Undo2Icon data-icon="inline-start" />
          )}
          <span className="max-sm:sr-only">{t("trash.restore")}</span>
        </Button>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("trash.deleteForever")}
                className="text-muted-foreground hover:text-destructive"
                disabled={restoring}
                onClick={() => onDelete(item)}
              />
            }
          >
            <Trash2Icon />
          </TooltipTrigger>
          <TooltipContent>{t("trash.deleteForever")}</TooltipContent>
        </Tooltip>
      </div>
    </li>
  )
})
