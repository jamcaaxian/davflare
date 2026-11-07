import { getRouteApi, Link } from "@tanstack/react-router"
import {
  ConstructionIcon,
  KeyRoundIcon,
  PaletteIcon,
  PlugIcon,
  ServerIcon,
  ShieldCheckIcon,
  ToggleRightIcon,
} from "lucide-react"
import type * as React from "react"

import { PageContainer, PageHeader } from "@/components/page"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { useT, type MessageKey } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { AppearanceSettings } from "./components/AppearanceSettings"
import { isSettingsSection, SETTINGS_SECTIONS, type SettingsSection } from "./index"

const settingsRoute = getRouteApi("/_app/settings/{-$section}")

const SECTIONS: Record<SettingsSection, { label: MessageKey; icon: React.ComponentType<{ className?: string }> }> = {
  appearance: { label: "settings.sectionAppearance", icon: PaletteIcon },
  features: { label: "settings.sectionFeatures", icon: ToggleRightIcon },
  access: { label: "settings.sectionAccess", icon: KeyRoundIcon },
  sessions: { label: "settings.sectionSessions", icon: ShieldCheckIcon },
  webdav: { label: "settings.sectionWebdav", icon: ServerIcon },
  integrations: { label: "settings.sectionIntegrations", icon: PlugIcon },
}

export function SettingsPage() {
  const t = useT()
  const { section } = settingsRoute.useParams()
  const active: SettingsSection = isSettingsSection(section) ? section : "appearance"

  return (
    <PageContainer>
      <PageHeader title={t("settings.title")} description={t("settings.description")} />

      <div className="flex flex-col gap-8 md:flex-row md:gap-10">
        <nav aria-label={t("settings.title")} className="md:w-52 md:shrink-0">
          <ul className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto px-4 md:sticky md:top-6 md:mx-0 md:flex-col md:overflow-visible md:px-0">
            {SETTINGS_SECTIONS.map((id) => {
              const { label, icon: Icon } = SECTIONS[id]
              const current = id === active
              return (
                <li key={id} className="shrink-0">
                  <Link
                    to="/settings/{-$section}"
                    params={{ section: id === "appearance" ? undefined : id }}
                    aria-current={current ? "page" : undefined}
                    className={cn(
                      "flex h-9 items-center gap-2.5 rounded-full px-3.5 text-sm font-medium whitespace-nowrap outline-none transition-colors md:rounded-2xl",
                      "focus-visible:ring-2 focus-visible:ring-ring/40",
                      current
                        ? "bg-muted text-foreground"
                        : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                    )}
                  >
                    <Icon className={cn("size-4", current && "text-brand-strong")} />
                    {t(label)}
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>

        <div className="min-w-0 flex-1">
          {active === "appearance" ? <AppearanceSettings /> : <PendingSection label={SECTIONS[active].label} />}
        </div>
      </div>
    </PageContainer>
  )
}

function PendingSection({ label }: { label: MessageKey }) {
  const t = useT()
  return (
    <Empty className="min-h-[18rem] rounded-3xl border border-dashed bg-surface/60">
      <EmptyHeader>
        <EmptyMedia variant="icon" className="size-11 rounded-2xl">
          <ConstructionIcon className="size-5" />
        </EmptyMedia>
        <EmptyTitle>{t(label)}</EmptyTitle>
        <EmptyDescription>{t("settings.sectionPending")}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}
