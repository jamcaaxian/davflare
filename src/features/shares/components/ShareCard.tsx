import * as React from "react"
import {
  ExternalLinkIcon,
  FolderIcon,
  KeyRoundIcon,
  LinkIcon,
  Trash2Icon,
} from "lucide-react"
import type { ShareSummary } from "@shared/api"

import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { FileIcon, FolderGlyph } from "@/features/files"
import { FileThumbnail } from "@/features/media"
import { formatDate } from "@/lib/format"
import { useLocale, useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { useShareItem } from "../api"
import { copyText } from "../lib/clipboard"
import { ExpiryBadge } from "./ExpiryBadge"
import { QrPopover } from "./QrPopover"

function IconAction({
  label,
  children,
  ...props
}: { label: string } & React.ComponentProps<typeof Button>) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            {...props}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/** One shared link: what it points at, how long it lives, and the things you do with it. */
export const ShareCard = React.memo(function ShareCard({
  share,
  onRevoke,
}: {
  share: ShareSummary
  onRevoke: (share: ShareSummary) => void
}) {
  const t = useT()
  const locale = useLocale()
  const item = useShareItem(share)

  return (
    <li
      data-testid="share-card"
      className={cn(
        "group/card flex flex-col gap-4 rounded-3xl bg-card p-4 shadow-card ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.08]",
        "transition-shadow duration-200 ease-out-strong hover-device:hover:shadow-card-hover"
      )}
    >
      <div className="flex items-center gap-3.5">
        <span className="relative size-14 shrink-0 overflow-hidden rounded-2xl bg-tile shadow-card ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.08]">
          {share.isDir ? (
            <span className="flex size-full items-center justify-center bg-card">
              <FolderGlyph className="w-8" />
            </span>
          ) : (
            <FileThumbnail
              item={item}
              size="grid"
              className="size-full object-cover"
              fallback={<FileIcon item={item} variant="tile" />}
            />
          )}
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <h3
            className="truncate text-[0.9375rem] font-medium"
            title={share.key}
          >
            {share.name}
          </h3>
          <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
            {share.isDir ? (
              <>
                <FolderIcon className="size-3.5 shrink-0" />
                <span>{t("shares.folder")}</span>
                <span aria-hidden>·</span>
              </>
            ) : null}
            <span className="truncate numeric">
              {t("shares.createdOn", {
                date: formatDate(share.createdAt, locale),
              })}
            </span>
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <ExpiryBadge expiresAt={share.expiresAt} />
        {share.extractCode ? (
          <span className="inline-flex h-6 items-center gap-1.5 rounded-3xl bg-muted px-2.5 numeric text-xs font-medium">
            <KeyRoundIcon className="size-3 text-muted-foreground" />
            {share.extractCode}
          </span>
        ) : null}
      </div>

      <div className="-mx-1 -mb-1 flex items-center gap-0.5 border-t pt-2.5">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void copyText(share.url, t("shares.linkCopied"))}
        >
          <LinkIcon data-icon="inline-start" />
          {t("shares.copyLink")}
        </Button>
        <div className="ml-auto flex items-center">
          <QrPopover url={share.url} />
          <IconAction
            label={t("shares.openLink")}
            nativeButton={false}
            render={
              <a href={share.url} target="_blank" rel="noopener noreferrer" />
            }
          >
            <ExternalLinkIcon />
          </IconAction>
          <IconAction
            label={t("shares.revoke")}
            className="text-muted-foreground hover:text-destructive"
            onClick={() => onRevoke(share)}
          >
            <Trash2Icon />
          </IconAction>
        </div>
      </div>
    </li>
  )
})
