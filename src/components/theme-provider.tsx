import * as React from "react"

import { usePrefs, type ThemePreference } from "@/lib/prefs"

type ResolvedTheme = "light" | "dark"

interface ThemeContextValue {
  theme: ThemePreference
  resolvedTheme: ResolvedTheme
  setTheme: (theme: ThemePreference) => void
}

const COLOR_SCHEME_QUERY = "(prefers-color-scheme: dark)"
/** Chrome colours mirrored into <meta name="theme-color"> (sidebar surface). */
const THEME_COLORS: Record<ResolvedTheme, string> = {
  light: "#f5f5f5",
  dark: "#0b0b0b",
}

const ThemeContext = React.createContext<ThemeContextValue | null>(null)

function systemTheme(): ResolvedTheme {
  if (typeof window === "undefined" || !window.matchMedia) return "light"
  return window.matchMedia(COLOR_SCHEME_QUERY).matches ? "dark" : "light"
}

function useSystemTheme(): ResolvedTheme {
  return React.useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia?.(COLOR_SCHEME_QUERY)
      query?.addEventListener("change", onChange)
      return () => query?.removeEventListener("change", onChange)
    },
    systemTheme,
    () => "light"
  )
}

/** Theme switches should not animate every transition-enabled element on the page. */
function suppressTransitions() {
  const style = document.createElement("style")
  style.appendChild(
    document.createTextNode(
      "*,*::before,*::after{-webkit-transition:none!important;transition:none!important}"
    )
  )
  document.head.appendChild(style)
  return () => {
    window.getComputedStyle(document.body)
    requestAnimationFrame(() => requestAnimationFrame(() => style.remove()))
  }
}

function applyTheme(resolved: ResolvedTheme) {
  const root = document.documentElement
  if (root.classList.contains(resolved)) return
  const restore = suppressTransitions()
  root.classList.remove("light", "dark")
  root.classList.add(resolved)
  document
    .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    .forEach((meta) => {
      meta.content = THEME_COLORS[resolved]
    })
  restore()
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = usePrefs((state) => state.theme)
  const setTheme = usePrefs((state) => state.setTheme)
  const system = useSystemTheme()
  const resolvedTheme = theme === "system" ? system : theme

  React.useLayoutEffect(() => {
    applyTheme(resolvedTheme)
  }, [resolvedTheme])

  const value = React.useMemo(
    () => ({ theme, resolvedTheme, setTheme }),
    [theme, resolvedTheme, setTheme]
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextValue {
  const context = React.useContext(ThemeContext)
  if (!context) throw new Error("useTheme must be used within <ThemeProvider>")
  return context
}
