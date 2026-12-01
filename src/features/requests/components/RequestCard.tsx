import * as React from "react"
import {
  ExternalLinkIcon,
  FolderOpenIcon,
  LinkIcon,
  OctagonXIcon,
  Trash2Icon,
} from "lucide-react"
import type { CollectStatus, CollectView } from "@shared/api"

import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { ExpiryBadge, QrPopover, copyText } from "@/features/shares"
import { formatBytes, formatDate, formatNumber } from "@/lib/format"
import { useLocale, useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { usagePercent, usageTone } from "../lib/usage"

const STATUS_LABEL = {
  active: "requests.statusActive",
  expired: "requests.statusExpired",
  disabled: "requests.statusDisabled",
} as const

function StatusPill({ status }: { status: CollectStatus }) {
  const t = useT()
  return (
    <span
      className="inline-flex h-6 items-center gap-1.5 rounded-3xl bg-muted px-2.5 text-xs font-medium"
      data-status={status}
    >
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          status === "active"
            ? "bg-success"
            : status === "expired"
              ? "bg-warning"
              : "bg-muted-foreground/60"
        )}
      />
      {t(STATUS_LABEL[status])}
    </span>
  )
}

function UsageBar({
  label,
  value,
  percent,
}: {
  label: string
  value: string
  percent: number
}) {
  const tone = usageTone(percent)
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="numeric font-medium">{value}</span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-1.5 overflow-hidden rounded-full bg-foreground/10"
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-300 ease-out-strong",
            tone === "full"
              ? "bg-destructive"
              : tone === "warn"
                ? "bg-warning"
                : "bg-brand"
          )}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  )
}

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

/** One file request link: where files go, its state, how full it is, and what you can do with it. */
export const RequestCard = React.memo(function RequestCard({
  request,
  onDisable,
  onDelete,
}: {
  request: CollectView
  onDisable: (request: CollectView) => void
  onDelete: (request: CollectView) => void
}) {
  const t = useT()
  const locale = useLocale()
  const active = request.status === "active"
  const filePercent = usagePercent(request.usage.files, request.limits.maxFiles)
  const bytePercent = usagePercent(
    request.usage.bytes,
    request.limits.maxTotalBytes
  )

  return (
    <li
      data-testid="request-card"
      data-status={request.status}
      className={cn(
        "flex flex-col gap-4 rounded-3xl bg-card p-4 shadow-card ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.08]",
        "transition-shadow duration-200 ease-out-strong hover-device:hover:shadow-card-hover",
        !active && "bg-card/70"
      )}
    >
      <div className="flex items-start gap-3.5">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-kind-folder/10 text-kind-folder">
          <FolderOpenIcon className="size-6" strokeWidth={1.6} />
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <h3
            className="truncate text-[0.9375rem] font-medium"
            title={request.folder || undefined}
          >
            {request.name || t("requests.rootFolder")}
          </h3>
          <p
            className={cn(
              "line-clamp-2 text-[0.8125rem] text-pretty",
              request.note ? "text-foreground/80" : "text-muted-foreground"
            )}
          >
            {request.note || t("requests.noteNone")}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <StatusPill status={request.status} />
        {active ? <ExpiryBadge expiresAt={request.expiresAt} /> : null}
        {request.pendingCount > 0 ? (
          <span className="inline-flex h-6 items-center rounded-3xl bg-brand-soft px-2.5 numeric text-xs font-medium text-brand-strong">
            {t("requests.uploading", { count: request.pendingCount })}
          </span>
        ) : null}
        <span className="ml-auto numeric text-xs text-muted-foreground">
          {t("requests.createdOn", {
            date: formatDate(request.createdAt, locale),
          })}
        </span>
      </div>

      <div className="grid gap-3 rounded-2xl bg-surface-sunken p-3.5 sm:grid-cols-2">
        <UsageBar
          label={t("requests.filesUsed")}
          value={t("requests.ofLimit", {
            used: formatNumber(request.usage.files, locale),
            limit: formatNumber(request.limits.maxFiles, locale),
          })}
          percent={filePercent}
        />
        <UsageBar
          label={t("requests.bytesUsed")}
          value={t("requests.ofLimit", {
            used: formatBytes(request.usage.bytes, locale),
            limit: formatBytes(request.limits.maxTotalBytes, locale),
          })}
          percent={bytePercent}
        />
      </div>

      <div className="-mx-1 -mb-1 flex items-center gap-0.5 border-t pt-2.5">
        <Button
          variant="secondary"
          size="sm"
          disabled={!active}
          onClick={() => void copyText(request.url, t("requests.linkCopied"))}
        >
          <LinkIcon data-icon="inline-start" />
          {t("requests.copyLink")}
        </Button>
        <div className="ml-auto flex items-center">
          {active ? <QrPopover url={request.url} /> : null}
          {active ? (
            <IconAction
              label={t("requests.openLink")}
              nativeButton={false}
              render={
                <a
                  href={request.url}
                  target="_blank"
                  rel="noopener noreferrer"
                />
              }
            >
              <ExternalLinkIcon />
            </IconAction>
          ) : null}
          {active ? (
            <IconAction
              label={t("requests.disable")}
              onClick={() => onDisable(request)}
            >
              <OctagonXIcon />
            </IconAction>
          ) : null}
          <IconAction
            label={t("requests.delete")}
            className="text-muted-foreground hover:text-destructive"
            onClick={() => onDelete(request)}
          >
            <Trash2Icon />
          </IconAction>
        </div>
      </div>
    </li>
  )
})
