import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import {
  ChevronRightIcon,
  HardDriveIcon,
  ListChecksIcon,
  RefreshCwIcon,
} from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { configApi } from "@/lib/api"
import { appOrigin } from "@/lib/paths"
import { usageQueryKey, usageQueryOptions } from "@/lib/config"
import { formatBytes, formatNumber, formatRelativeTime } from "@/lib/format"
import { useLocale, useT } from "@/lib/i18n"

import pkg from "../../../../package.json"
import {
  IconTile,
  SectionHeader,
  SettingsGroup,
  SettingsRow,
} from "./SettingsLayout"

/** R2's monthly free storage, used as the scale of the usage bar (there is no hard cap). */
export const FREE_TIER_BYTES = 10 * 1024 ** 3

/** Share of the free tier in use, clamped to 0–1. */
export function freeTierShare(bytes: number): number {
  return Math.min(1, Math.max(0, bytes / FREE_TIER_BYTES))
}

function StorageGroup() {
  const t = useT()
  const locale = useLocale()
  const queryClient = useQueryClient()
  const usage = useQuery(usageQueryOptions())
  const recount = useMutation({
    mutationFn: () => configApi.usage(true),
    onSuccess: (next) => queryClient.setQueryData(usageQueryKey, next),
    onError: () => toast.error(t("common.unknownError")),
  })
  const data = usage.data
  const total = data ? data.bytes + data.internalBytes : 0

  return (
    <SettingsGroup
      title={t("settings.storageTitle")}
      description={t("settings.storageFreeTier")}
      actions={
        <Button
          variant="outline"
          size="sm"
          disabled={recount.isPending}
          onClick={() => recount.mutate()}
        >
          {recount.isPending ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <RefreshCwIcon data-icon="inline-start" />
          )}
          {t("settings.recount")}
        </Button>
      }
    >
      <div className="space-y-4 px-5 py-5">
        {usage.isPending ? (
          <div className="space-y-3">
            <Skeleton className="h-7 w-40 rounded-full" />
            <Skeleton className="h-2.5 w-full rounded-full" />
          </div>
        ) : usage.isError || !data ? (
          <p className="text-sm text-muted-foreground">
            {t("common.unknownError")}
          </p>
        ) : (
          <>
            <div className="flex items-center gap-4">
              <IconTile icon={HardDriveIcon} tone="--kind-folder" size="lg" />
              <div className="min-w-0">
                <div className="numeric text-2xl font-semibold tracking-tight">
                  {formatBytes(data.bytes, locale)}
                </div>
                <div className="numeric text-[0.8125rem] text-muted-foreground">
                  {t("settings.storageFiles", {
                    count: formatNumber(data.objects, locale),
                  })}
                </div>
              </div>
            </div>
            <div
              role="progressbar"
              aria-label={t("settings.storageTitle")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(freeTierShare(total) * 100)}
              className="h-2.5 overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-brand transition-[width] duration-500"
                style={{
                  width: `${Math.max(freeTierShare(total) * 100, total > 0 ? 1.5 : 0)}%`,
                }}
              />
            </div>
            <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 numeric text-xs text-muted-foreground">
              <span>
                {t("settings.storageInternal", {
                  size: formatBytes(data.internalBytes, locale),
                })}
              </span>
              <span>
                {t("settings.countedAgo", {
                  time: formatRelativeTime(data.updatedAt, locale),
                })}
              </span>
            </div>
          </>
        )}
      </div>
    </SettingsGroup>
  )
}

export function AboutSection() {
  const t = useT()
  return (
    <div>
      <SectionHeader
        title={t("settings.sectionAbout")}
        description={t("settings.aboutIntro")}
      />
      <div className="space-y-8">
        <StorageGroup />

        <SettingsGroup title={t("settings.aboutTitle")}>
          <SettingsRow
            label={t("settings.version")}
            control={
              <span className="font-mono numeric text-sm">v{pkg.version}</span>
            }
          />
          <SettingsRow
            label={t("settings.runtime")}
            control={
              <span className="text-sm text-muted-foreground">
                {t("settings.runtimeValue")}
              </span>
            }
          />
          <SettingsRow
            label={t("settings.domain")}
            control={
              <span className="font-mono text-sm">
                {new URL(appOrigin()).host}
              </span>
            }
          />
        </SettingsGroup>

        <SettingsGroup>
          <Link
            to="/setup"
            className="flex items-center gap-3.5 px-5 py-4 transition-colors outline-none hover:bg-muted/40 focus-visible:bg-muted/60"
          >
            <IconTile icon={ListChecksIcon} tone="--success" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">
                {t("settings.setupCheck")}
              </span>
              <span className="block text-[0.8125rem] text-pretty text-muted-foreground">
                {t("settings.setupCheckHint")}
              </span>
            </span>
            <span className="hidden text-sm font-medium text-brand-strong sm:block">
              {t("settings.runCheck")}
            </span>
            <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
          </Link>
        </SettingsGroup>
      </div>
    </div>
  )
}
