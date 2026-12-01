/**
 * Typed, dependency-free i18n.
 *
 * Each feature owns a dictionary (`defineMessages({ key: { zh, en } })`) and the app registers all
 * of them as namespaces (src/app/i18n.ts). Keys are `"<namespace>.<key>"` and are checked at
 * compile time through the `I18nRegister` interface, the same module-augmentation pattern
 * TanStack Router uses for its route tree.
 */

export type Locale = "zh" | "en"

export const LOCALES: readonly Locale[] = ["zh", "en"]

export type MessageVars = Record<string, string | number>

/** A message is a template with `{name}` placeholders, or a function for plurals/logic. */
export type MessageValue = string | ((vars: MessageVars) => string)

export type MessageEntry = Readonly<Record<Locale, MessageValue>>

export type MessageDict = Readonly<Record<string, MessageEntry>>

export type MessageCatalog = Readonly<Record<string, MessageDict>>

/** Augment this from the app: `interface I18nRegister { catalog: typeof catalog }`. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface I18nRegister {}

export type RegisteredCatalog = I18nRegister extends {
  catalog: infer C extends MessageCatalog
}
  ? C
  : MessageCatalog

export type MessageKey = {
  [
    N in keyof RegisteredCatalog & string
  ]: `${N}.${keyof RegisteredCatalog[N] & string}`
}[keyof RegisteredCatalog & string]

export type Translate = (key: MessageKey, vars?: MessageVars) => string

export function defineMessages<const D extends MessageDict>(dict: D): D {
  return dict
}

export function interpolate(template: string, vars?: MessageVars): string {
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name)
      ? String(vars[name])
      : match
  )
}

/** "system" follows the browser: any zh* tag → Chinese, otherwise English. */
export function resolveLocale(
  preference: "system" | Locale,
  languages: readonly string[]
): Locale {
  if (preference !== "system") return preference
  for (const tag of languages) {
    const lower = tag.toLowerCase()
    if (lower.startsWith("zh")) return "zh"
    if (lower.startsWith("en")) return "en"
  }
  return "en"
}

/** BCP 47 tag for Intl APIs and `<html lang>`. */
export function intlLocale(locale: Locale): string {
  return locale === "zh" ? "zh-CN" : "en"
}

let catalog: MessageCatalog = {}
let currentLocale: Locale = "en"

export function registerCatalog(next: MessageCatalog) {
  catalog = next
}

export function setCurrentLocale(locale: Locale) {
  currentLocale = locale
}

export function getCurrentLocale(): Locale {
  return currentLocale
}

/** Translate outside React (toasts from mutation callbacks, imperative code). */
export function translate(
  key: MessageKey,
  vars?: MessageVars,
  locale: Locale = currentLocale
): string {
  const dot = key.indexOf(".")
  const namespace = key.slice(0, dot)
  const name = key.slice(dot + 1)
  const entry = catalog[namespace]?.[name]
  if (!entry) {
    if (import.meta.env.DEV) console.warn(`[i18n] missing message "${key}"`)
    return key
  }
  const value = entry[locale] ?? entry.en
  return typeof value === "function"
    ? value(vars ?? {})
    : interpolate(value, vars)
}
