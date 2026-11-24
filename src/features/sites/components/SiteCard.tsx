import * as React from "react"
import { Link } from "@tanstack/react-router"
import {
  ArchiveRestoreIcon,
  ExternalLinkIcon,
  FolderOpenIcon,
  GlobeLockIcon,
  LinkIcon,
  LockKeyholeIcon,
  MoreHorizontalIcon,
  RouteIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
} from "lucide-react"
import type { SiteSummary } from "@shared/api"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { QrPopover, copyText } from "@/features/shares"
import { formatBytes, formatDate } from "@/lib/format"
import { useLocale, useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { siteKind } from "../lib/filter"
import { kindMeta } from "../lib/kinds"
import { publicUrl } from "../lib/urls"
import { KindTile } from "./KindTile"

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

function Chip({
  icon: Icon,
  children,
  title,
}: {
  icon?: React.ComponentType<{ className?: string }>
  children: React.ReactNode
  title?: string
}) {
  return (
    <span
      title={title}
      className="inline-flex h-6 max-w-full items-center gap-1.5 rounded-3xl bg-muted px-2.5 text-xs font-medium text-muted-foreground"
    >
      {Icon ? <Icon className="size-3 shrink-0" /> : null}
      <span className="truncate">{children}</span>
    </span>
  )
}

/** One site: what it is, where it lives, how it is protected, and what you can do with it. */
export const SiteCard = React.memo(function SiteCard({
  site,
  sitesHost,
  onSettings,
  onDeploy,
  onDelete,
}: {
  site: SiteSummary
  sitesHost: string | null
  onSettings: (site: SiteSummary) => void
  onDeploy: (site: SiteSummary) => void
  onDelete: (site: SiteSummary) => void
}) {
  const t = useT()
  const locale = useLocale()
  const kind = siteKind(site)
  const url = publicUrl(site, sitesHost)
  const shown = url ? url.replace(/^https:\/\//, "") : `${site.slug}/`
  const stats = site.stats

  return (
    <li
      data-testid="site-card"
      className={cn(
        "group/card flex flex-col gap-4 rounded-3xl bg-card p-4 shadow-card ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.08]",
        "transition-shadow duration-200 ease-out-strong hover-device:hover:shadow-card-hover"
      )}
    >
      <div className="flex items-start gap-3.5">
        <KindTile kind={kind} className="size-12" />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-2">
            <h3
              className="truncate text-[0.9375rem] font-medium"
              title={site.slug}
            >
              {site.title || site.slug}
            </h3>
          </div>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="shrink-0">{t(kindMeta(kind).label)}</span>
            {site.title ? (
              <>
                <span aria-hidden>·</span>
                <span className="truncate numeric">{site.slug}</span>
              </>
            ) : null}
          </p>
        </div>
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger
              render={
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("common.more")}
                      className="-mt-1 -mr-1.5"
                    />
                  }
                />
              }
            >
              <MoreHorizontalIcon />
            </TooltipTrigger>
            <TooltipContent>{t("common.more")}</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => onDeploy(site)}>
              <ArchiveRestoreIcon />
              {t("sites.deployZip")}
            </DropdownMenuItem>
            <DropdownMenuItem
              render={
                <Link to="/files/$" params={{ _splat: `sites/${site.slug}` }} />
              }
            >
              <FolderOpenIcon />
              {t("sites.manageFiles")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onClick={() => onDelete(site)}
            >
              <Trash2Icon />
              {t("sites.delete")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {url ? (
        <button
          type="button"
          onClick={() => void copyText(url, t("sites.linkCopied"))}
          title={t("sites.copyLink")}
          className="flex min-w-0 items-center gap-2 rounded-2xl bg-surface-sunken px-3 py-2 text-left transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/30 hover-device:hover:bg-muted"
        >
          <LinkIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate numeric text-[0.8125rem]">{shown}</span>
        </button>
      ) : (
        <p className="rounded-2xl bg-surface-sunken px-3 py-2 text-[0.8125rem] text-muted-foreground">
          {t("sites.noAddress")}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        {site.hostname ? (
          <Chip icon={GlobeLockIcon} title={t("sites.customDomain")}>
            {site.hostname}
          </Chip>
        ) : null}
        {site.passwordProtected ? (
          <Chip icon={LockKeyholeIcon}>{t("sites.protected")}</Chip>
        ) : null}
        {site.spa ? <Chip icon={RouteIcon}>{t("sites.spa")}</Chip> : null}
        {stats ? (
          <Chip>
            <span className="numeric">
              {t("sites.statsLine", {
                count: stats.objects,
                size: formatBytes(stats.size, locale),
              })}
              {stats.truncated ? "+" : ""}
            </span>
          </Chip>
        ) : null}
        {site.updatedAt ? (
          <Chip>
            <span className="numeric">
              {t("sites.updatedOn", {
                date: formatDate(site.updatedAt, locale),
              })}
            </span>
          </Chip>
        ) : null}
      </div>

      <div className="-mx-1 -mb-1 flex items-center gap-0.5 border-t pt-2.5">
        <Button
          variant="secondary"
          size="sm"
          disabled={!url}
          onClick={() => url && void copyText(url, t("sites.linkCopied"))}
        >
          <LinkIcon data-icon="inline-start" />
          {t("sites.copyLink")}
        </Button>
        <div className="ml-auto flex items-center">
          {url ? <QrPopover url={url} /> : null}
          {url ? (
            <IconAction
              label={t("sites.open")}
              nativeButton={false}
              render={
                <a href={url} target="_blank" rel="noopener noreferrer" />
              }
            >
              <ExternalLinkIcon />
            </IconAction>
          ) : null}
          <IconAction
            label={t("sites.settings")}
            onClick={() => onSettings(site)}
          >
            <SlidersHorizontalIcon />
          </IconAction>
        </div>
      </div>
    </li>
  )
})
