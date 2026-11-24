import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import {
  ArrowUpRightIcon,
  CheckIcon,
  CircleAlertIcon,
  MinusIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react"
import type { SetupCheck, SetupCheckStatus } from "@shared/api"

import { PageContainer, PageHeader } from "@/components/page"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { isApiError } from "@/lib/api"
import { formatRelativeTime } from "@/lib/format"
import { useLocale, useT, type MessageKey } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { setupQueryOptions } from "./api"
import { CodeBlock } from "./components/copy"
import { Callout } from "./components/SettingsLayout"
import { setupDocsUrl, sortChecks, summarizeChecks } from "./setup"

const STATUS: Record<
  SetupCheckStatus,
  {
    label: MessageKey
    icon: React.ComponentType<{ className?: string }>
    tile: string
    badge: string
  }
> = {
  green: {
    label: "settings.statusGreen",
    icon: CheckIcon,
    tile: "bg-success/15 text-success",
    badge: "text-success",
  },
  red: {
    label: "settings.statusRed",
    icon: XIcon,
    tile: "bg-destructive/12 text-destructive",
    badge: "text-destructive",
  },
  warn: {
    label: "settings.statusWarn",
    icon: TriangleAlertIcon,
    tile: "bg-warning/18 text-warning",
    badge: "text-warning",
  },
  skipped: {
    label: "settings.statusSkipped",
    icon: MinusIcon,
    tile: "bg-muted text-muted-foreground",
    badge: "text-muted-foreground",
  },
}

function CheckRow({ check }: { check: SetupCheck }) {
  const t = useT()
  const locale = useLocale()
  const meta = STATUS[check.status]
  const Icon = meta.icon
  const message = check.message[locale]
  return (
    <li
      data-status={check.status}
      className="flex items-start gap-3.5 px-5 py-4"
    >
      <span
        aria-hidden
        className={cn(
          "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full",
          meta.tile
        )}
      >
        <Icon className="size-4 stroke-[2.5]" />
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
          <h3 className="text-sm font-medium">{check.title[locale]}</h3>
          <span className={cn("text-xs font-medium", meta.badge)}>
            {t(meta.label)}
          </span>
          {check.durationMs !== undefined ? (
            <span className="numeric text-xs text-muted-foreground">
              {check.durationMs} ms
            </span>
          ) : null}
        </div>
        {message ? (
          <p className="text-[0.8125rem] text-pretty text-muted-foreground">
            {message}
          </p>
        ) : null}
        {check.docs && (check.status === "red" || check.status === "warn") ? (
          <a
            href={setupDocsUrl(check.docs, locale)}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1 text-[0.8125rem] font-medium text-brand-strong underline-offset-4 hover:underline"
          >
            {t("settings.docs")}
            <ArrowUpRightIcon className="size-3.5" />
          </a>
        ) : null}
      </div>
    </li>
  )
}

function SkeletonRows() {
  return (
    <>
      {Array.from({ length: 5 }, (_, index) => (
        <li key={index} className="flex items-center gap-3.5 px-5 py-4">
          <Skeleton className="size-8 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-36 rounded-full" />
            <Skeleton className="h-3 w-72 max-w-full rounded-full" />
          </div>
        </li>
      ))}
    </>
  )
}

export function SetupPage() {
  const t = useT()
  const locale = useLocale()
  const setup = useQuery(setupQueryOptions())
  const data = setup.data
  const summary = data ? summarizeChecks(data.checks) : null
  const checking = setup.isFetching

  const headline = !summary
    ? t("settings.setupRunning")
    : summary.overall === "ready"
      ? t("settings.setupReady")
      : summary.overall === "issues"
        ? t("settings.setupIssues", { count: summary.red })
        : t("settings.setupWarnings", { count: summary.warn })
  const detail = !summary
    ? ""
    : summary.overall === "ready"
      ? t("settings.setupReadyHint")
      : summary.overall === "issues"
        ? t("settings.setupIssuesHint")
        : t("settings.setupWarningsHint")
  const tone: SetupCheckStatus = !summary
    ? "skipped"
    : summary.overall === "ready"
      ? "green"
      : summary.overall === "issues"
        ? "red"
        : "warn"
  const ToneIcon = !summary
    ? Spinner
    : tone === "green"
      ? CheckIcon
      : tone === "red"
        ? CircleAlertIcon
        : TriangleAlertIcon

  return (
    <PageContainer className="max-w-3xl">
      <PageHeader
        title={t("settings.setupTitle")}
        description={t("settings.setupDescription")}
        actions={
          <Button
            variant="outline"
            disabled={checking}
            onClick={() => void setup.refetch()}
          >
            {checking ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <RefreshCwIcon data-icon="inline-start" />
            )}
            {t("settings.recheck")}
          </Button>
        }
      />

      {setup.isError && !data ? (
        <Callout tone="danger" icon={CircleAlertIcon}>
          {t("settings.setupFailed", {
            message: isApiError(setup.error)
              ? setup.error.message
              : t("common.unknownError"),
          })}
        </Callout>
      ) : (
        <div className="space-y-6">
          <div
            data-testid="setup-summary"
            data-overall={summary?.overall ?? "loading"}
            className="flex items-center gap-4 rounded-3xl bg-card p-5 shadow-card ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.07]"
          >
            <span
              aria-hidden
              className={cn(
                "flex size-12 shrink-0 items-center justify-center rounded-2xl",
                STATUS[tone].tile
              )}
            >
              <ToneIcon className="size-6" />
            </span>
            <div className="min-w-0 flex-1">
              <div
                role="status"
                className="text-lg font-semibold tracking-tight"
              >
                {headline}
              </div>
              {detail ? (
                <p className="text-sm text-pretty text-muted-foreground">
                  {detail}
                </p>
              ) : null}
            </div>
            {data ? (
              <span className="hidden shrink-0 numeric text-xs text-muted-foreground sm:block">
                {t("settings.checkedAgo", {
                  time: formatRelativeTime(data.checkedAt, locale),
                })}
              </span>
            ) : null}
          </div>

          <ul
            aria-busy={checking}
            className="divide-y divide-border/70 overflow-hidden rounded-3xl bg-card shadow-card ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.07]"
          >
            {data ? (
              sortChecks(data.checks).map((check) => (
                <CheckRow key={check.id} check={check} />
              ))
            ) : (
              <SkeletonRows />
            )}
          </ul>

          {data ? (
            <section className="space-y-3">
              <header className="space-y-1 px-1">
                <h2 className="text-[0.9375rem] font-semibold tracking-tight">
                  {t("settings.mcpConfig")}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {t("settings.setupMcpHint")}
                </p>
              </header>
              <CodeBlock
                code={data.mcpJson}
                label={t("settings.mcpConfig")}
                maxHeight="14rem"
              />
            </section>
          ) : null}

          <p className="px-1 text-sm text-muted-foreground">
            <Link
              to="/settings/{-$section}"
              params={{ section: "features" }}
              className="font-medium text-brand-strong underline-offset-4 hover:underline"
            >
              {t("settings.openFeatures")}
            </Link>
          </p>
        </div>
      )}
    </PageContainer>
  )
}
