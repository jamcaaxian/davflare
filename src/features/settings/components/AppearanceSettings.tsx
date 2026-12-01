import { CheckIcon } from "lucide-react"

import { SegmentedControl } from "@/components/segmented-control"
import { useTheme } from "@/components/theme-provider"
import { useT } from "@/lib/i18n"
import {
  usePrefs,
  type Density,
  type LanguagePreference,
  type ThemePreference,
} from "@/lib/prefs"
import { cn } from "@/lib/utils"

import { SettingsGroup, SettingsRow } from "./SettingsLayout"

/** Literal swatches for the theme previews (illustrations, not UI tokens). */
const SWATCH = {
  light: {
    chrome: "oklch(0.965 0 0)",
    panel: "oklch(1 0 0)",
    line: "oklch(0.9 0 0)",
    ink: "oklch(0.82 0 0)",
  },
  dark: {
    chrome: "oklch(0.13 0 0)",
    panel: "oklch(0.2 0 0)",
    line: "oklch(0.3 0 0)",
    ink: "oklch(0.4 0 0)",
  },
} as const

function WindowMock({ tone }: { tone: "light" | "dark" }) {
  const c = SWATCH[tone]
  return (
    <div
      className="flex size-full gap-1.5 p-1.5"
      style={{ background: c.chrome }}
    >
      <div className="flex w-[28%] flex-col gap-1 pt-1.5 pl-0.5">
        <div
          className="h-1.5 w-3/4 rounded-full"
          style={{ background: "oklch(0.7 0.18 48)" }}
        />
        <div
          className="h-1.5 w-2/3 rounded-full"
          style={{ background: c.ink }}
        />
        <div
          className="h-1.5 w-1/2 rounded-full"
          style={{ background: c.ink }}
        />
      </div>
      <div
        className="grid flex-1 grid-cols-3 gap-1 rounded-md p-1.5"
        style={{ background: c.panel, boxShadow: `0 0 0 1px ${c.line}` }}
      >
        {Array.from({ length: 6 }, (_, index) => (
          <div
            key={index}
            className="rounded-[3px]"
            style={{ background: c.line }}
          />
        ))}
      </div>
    </div>
  )
}

function ThemeOption({
  value,
  label,
  active,
  onSelect,
}: {
  value: ThemePreference
  label: string
  active: boolean
  onSelect: (value: ThemePreference) => void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={() => onSelect(value)}
      className="group/theme flex flex-col items-center gap-2.5 rounded-2xl outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
    >
      <div
        className={cn(
          "relative aspect-[16/10] w-full overflow-hidden rounded-2xl ring-1 ring-foreground/10 transition-[box-shadow] duration-150",
          active
            ? "ring-2 ring-selection-ring"
            : "group-hover/theme:ring-foreground/25"
        )}
      >
        {value === "system" ? (
          <div className="relative size-full">
            <WindowMock tone="light" />
            <div className="absolute inset-0 [clip-path:polygon(100%_0,100%_100%,0_100%)]">
              <WindowMock tone="dark" />
            </div>
          </div>
        ) : (
          <WindowMock tone={value} />
        )}
        {active ? (
          <span className="absolute right-1.5 bottom-1.5 flex size-5 items-center justify-center rounded-full bg-brand text-brand-foreground shadow-sm">
            <CheckIcon className="size-3" strokeWidth={3} />
          </span>
        ) : null}
      </div>
      <span
        className={cn(
          "text-[0.8125rem]",
          active ? "font-medium text-foreground" : "text-muted-foreground"
        )}
      >
        {label}
      </span>
    </button>
  )
}

export function AppearanceSettings() {
  const t = useT()
  const { theme, setTheme } = useTheme()
  const language = usePrefs((state) => state.language)
  const setLanguage = usePrefs((state) => state.setLanguage)
  const density = usePrefs((state) => state.density)
  const setDensity = usePrefs((state) => state.setDensity)

  return (
    <div className="space-y-8">
      <SettingsGroup>
        <SettingsRow label={t("settings.theme")} hint={t("settings.themeHint")}>
          <div
            role="radiogroup"
            aria-label={t("settings.theme")}
            className="grid grid-cols-3 gap-3 sm:max-w-md sm:gap-4"
          >
            <ThemeOption
              value="system"
              label={t("shell.themeSystem")}
              active={theme === "system"}
              onSelect={setTheme}
            />
            <ThemeOption
              value="light"
              label={t("shell.themeLight")}
              active={theme === "light"}
              onSelect={setTheme}
            />
            <ThemeOption
              value="dark"
              label={t("shell.themeDark")}
              active={theme === "dark"}
              onSelect={setTheme}
            />
          </div>
        </SettingsRow>
        <SettingsRow
          label={t("settings.language")}
          hint={t("settings.languageHint")}
          control={
            <SegmentedControl<LanguagePreference>
              aria-label={t("settings.language")}
              value={language}
              onValueChange={setLanguage}
              options={[
                { value: "system", label: t("shell.languageSystem") },
                { value: "zh", label: t("shell.languageZh") },
                { value: "en", label: t("shell.languageEn") },
              ]}
            />
          }
        />
        <SettingsRow
          label={t("settings.density")}
          hint={t("settings.densityHint")}
          control={
            <SegmentedControl<Density>
              aria-label={t("settings.density")}
              value={density}
              onValueChange={setDensity}
              options={[
                { value: "comfortable", label: t("files.densityComfortable") },
                { value: "compact", label: t("files.densityCompact") },
              ]}
            />
          }
        />
      </SettingsGroup>
    </div>
  )
}
