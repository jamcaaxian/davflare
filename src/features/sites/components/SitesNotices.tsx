import type * as React from "react"
import { Link } from "@tanstack/react-router"
import {
  GlobeIcon,
  GlobeLockIcon,
  SettingsIcon,
  TriangleAlertIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { useT } from "@/lib/i18n"

/** `SITES_HOST` is not set: sites can be made, but they have no public address yet. */
export function NoHostBanner() {
  const t = useT()
  return (
    <section
      aria-labelledby="no-host-title"
      data-testid="no-host-banner"
      className="mb-6 rounded-3xl bg-warning/10 p-4 ring-1 ring-warning/25 sm:p-5"
    >
      <div className="flex items-start gap-3.5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-background text-warning shadow-card">
          <TriangleAlertIcon className="size-[1.125rem]" />
        </span>
        <div className="min-w-0 space-y-3">
          <div className="space-y-1">
            <h2 id="no-host-title" className="text-sm font-semibold">
              {t("sites.noHostTitle")}
            </h2>
            <p className="text-[0.8125rem] text-pretty text-muted-foreground">
              {t("sites.noHostBody")}
            </p>
          </div>
          <ol className="grid gap-2 text-[0.8125rem]">
            {(["noHostStep1", "noHostStep2", "noHostStep3"] as const).map(
              (key, index) => (
                <li key={key} className="flex gap-2.5">
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-background numeric text-[0.6875rem] font-semibold shadow-card">
                    {index + 1}
                  </span>
                  <span className="text-pretty">{t(`sites.${key}`)}</span>
                </li>
              )
            )}
          </ol>
          <p className="text-xs text-pretty text-muted-foreground">
            {t("sites.noHostWarning")}
          </p>
        </div>
      </div>
    </section>
  )
}

/** The `sites` feature switch is off. */
export function SitesDisabled() {
  const t = useT()
  return (
    <Empty
      className="min-h-[22rem] rounded-4xl border border-dashed bg-surface/60"
      data-testid="sites-disabled"
    >
      <EmptyHeader>
        <EmptyMedia
          variant="icon"
          className="size-12 rounded-2xl bg-muted text-muted-foreground"
        >
          <GlobeLockIcon className="size-6" />
        </EmptyMedia>
        <EmptyTitle>{t("sites.disabledTitle")}</EmptyTitle>
        <EmptyDescription>{t("sites.disabledBody")}</EmptyDescription>
      </EmptyHeader>
      <Button
        render={
          <Link to="/settings/{-$section}" params={{ section: "features" }} />
        }
        nativeButton={false}
      >
        <SettingsIcon data-icon="inline-start" />
        {t("sites.openFeatures")}
      </Button>
    </Empty>
  )
}

export function SitesEmpty({ action }: { action: React.ReactNode }) {
  const t = useT()
  return (
    <Empty
      className="min-h-[22rem] rounded-4xl border border-dashed bg-surface/60"
      data-testid="sites-empty"
    >
      <EmptyHeader>
        <EmptyMedia
          variant="icon"
          className="size-12 rounded-2xl bg-brand-soft text-brand-strong"
        >
          <GlobeIcon className="size-6" />
        </EmptyMedia>
        <EmptyTitle>{t("sites.emptyTitle")}</EmptyTitle>
        <EmptyDescription>{t("sites.emptyBody")}</EmptyDescription>
      </EmptyHeader>
      {action}
    </Empty>
  )
}
