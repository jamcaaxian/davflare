import { getRouteApi, Link } from "@tanstack/react-router"
import {
  InfoIcon,
  KeyRoundIcon,
  PaletteIcon,
  PlugIcon,
  ServerIcon,
  ShieldCheckIcon,
  ToggleRightIcon,
} from "lucide-react"
import * as React from "react"

import { PageContainer, PageHeader } from "@/components/page"
import { getApiConfig } from "@/lib/api"
import { useT, type MessageKey } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { AboutSection } from "./components/AboutSection"
import { AccessSection } from "./components/AccessSection"
import { AppearanceSettings } from "./components/AppearanceSettings"
import { FeaturesSection } from "./components/FeaturesSection"
import { IntegrationsSection } from "./components/IntegrationsSection"
import { SecuritySection } from "./components/SecuritySection"
import { TokenWizard } from "./components/TokenWizard"
import { WebdavSection } from "./components/WebdavSection"
import {
  isSettingsSection,
  SETTINGS_SECTIONS,
  type SettingsSection,
} from "./index"

const settingsRoute = getRouteApi("/_app/settings/{-$section}")

const SECTIONS: Record<
  SettingsSection,
  { label: MessageKey; icon: React.ComponentType<{ className?: string }> }
> = {
  appearance: { label: "settings.sectionAppearance", icon: PaletteIcon },
  features: { label: "settings.sectionFeatures", icon: ToggleRightIcon },
  access: { label: "settings.sectionAccess", icon: KeyRoundIcon },
  sessions: { label: "settings.sectionSessions", icon: ShieldCheckIcon },
  webdav: { label: "settings.sectionWebdav", icon: ServerIcon },
  integrations: { label: "settings.sectionIntegrations", icon: PlugIcon },
  about: { label: "settings.sectionAbout", icon: InfoIcon },
}

export function SettingsPage() {
  const t = useT()
  const { section } = settingsRoute.useParams()
  // Passkeys and the session list need the cookie session, which the extension embed does not have.
  const sections = React.useMemo(
    () =>
      getApiConfig().mode === "embed"
        ? SETTINGS_SECTIONS.filter(
            (id): id is SettingsSection => id !== "sessions"
          )
        : SETTINGS_SECTIONS,
    []
  )
  const active: SettingsSection =
    isSettingsSection(section) &&
    (sections as readonly string[]).includes(section)
      ? section
      : "appearance"
  // On phones the section list scrolls sideways: keep the current one in view.
  const activeRef = React.useRef<HTMLAnchorElement>(null)
  React.useEffect(() => {
    activeRef.current?.scrollIntoView?.({ inline: "center", block: "nearest" })
  }, [active])

  return (
    <PageContainer>
      <PageHeader
        title={t("settings.title")}
        description={t("settings.description")}
      />

      <div className="flex flex-col gap-8 md:flex-row md:gap-10">
        <nav aria-label={t("settings.title")} className="md:w-52 md:shrink-0">
          <ul className="-mx-4 no-scrollbar flex gap-1 overflow-x-auto px-4 md:sticky md:top-6 md:mx-0 md:flex-col md:overflow-visible md:px-0">
            {sections.map((id) => {
              const { label, icon: Icon } = SECTIONS[id]
              const current = id === active
              return (
                <li key={id} className="shrink-0">
                  <Link
                    ref={current ? activeRef : undefined}
                    to="/settings/{-$section}"
                    params={{ section: id === "appearance" ? undefined : id }}
                    aria-current={current ? "page" : undefined}
                    className={cn(
                      "flex h-9 items-center gap-2.5 rounded-full px-3.5 text-sm font-medium whitespace-nowrap transition-colors outline-none md:rounded-2xl",
                      "focus-visible:ring-2 focus-visible:ring-ring/40",
                      current
                        ? "bg-muted text-foreground"
                        : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                    )}
                  >
                    <Icon
                      className={cn("size-4", current && "text-brand-strong")}
                    />
                    {t(label)}
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>

        <div className="min-w-0 flex-1">
          <SectionBody section={active} />
        </div>
      </div>
      <TokenWizard />
    </PageContainer>
  )
}

const BODIES: Record<SettingsSection, React.ComponentType> = {
  appearance: AppearanceSettings,
  features: FeaturesSection,
  access: AccessSection,
  webdav: WebdavSection,
  sessions: SecuritySection,
  integrations: IntegrationsSection,
  about: AboutSection,
}

function SectionBody({ section }: { section: SettingsSection }) {
  const Body = BODIES[section]
  return <Body />
}
