import * as React from "react"

import { usePrefs } from "@/lib/prefs"

import {
  intlLocale,
  resolveLocale,
  setCurrentLocale,
  translate,
  type Locale,
  type MessageKey,
  type MessageVars,
  type Translate,
} from "./core"

export * from "./core"

interface I18nContextValue {
  locale: Locale
  t: Translate
}

const I18nContext = React.createContext<I18nContextValue | null>(null)

function browserLanguages(): readonly string[] {
  if (typeof navigator === "undefined") return []
  return navigator.languages?.length
    ? navigator.languages
    : [navigator.language]
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const preference = usePrefs((state) => state.language)
  const locale = resolveLocale(preference, browserLanguages())

  // Keep the module-level locale in sync during render so children translate consistently.
  setCurrentLocale(locale)

  React.useEffect(() => {
    document.documentElement.lang = intlLocale(locale)
  }, [locale])

  const value = React.useMemo<I18nContextValue>(
    () => ({
      locale,
      t: (key: MessageKey, vars?: MessageVars) => translate(key, vars, locale),
    }),
    [locale]
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

function useI18n(): I18nContextValue {
  const context = React.useContext(I18nContext)
  if (!context) throw new Error("useT must be used within <I18nProvider>")
  return context
}

/** `const t = useT(); t("files.emptyTitle", { name })` — keys are type-checked. */
export function useT(): Translate {
  return useI18n().t
}

export function useLocale(): Locale {
  return useI18n().locale
}
