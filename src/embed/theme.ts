import { usePrefs, type ThemePreference } from "@/lib/prefs"

import { getChrome, type ChromeLike } from "./chrome"

/** The extension's shared appearance preference (`extension/theme.js`). */
export const THEME_KEY = "davflare.themeMode"

function valid(value: unknown): value is ThemePreference {
  return value === "system" || value === "light" || value === "dark"
}

/**
 * Keeps the drive's theme and the extension's in step, in both directions: the drive follows
 * `chrome.storage.local["davflare.themeMode"]`, and picking a theme in the drive's settings is
 * written back so the rest of the extension follows. Returns the cleanup.
 */
export function syncThemeWithExtension(
  chromeApi: ChromeLike | undefined = getChrome()
): () => void {
  const storage = chromeApi?.storage
  if (!storage) return () => undefined
  let remote: ThemePreference | undefined

  void storage.local.get(THEME_KEY).then((stored) => {
    const value = stored[THEME_KEY]
    if (valid(value)) {
      remote = value
      usePrefs.getState().setTheme(value)
    }
  })
  const onChanged = (
    changes: Record<string, { newValue?: unknown }>,
    area: string
  ) => {
    const value = changes[THEME_KEY]?.newValue
    if (area !== "local" || !valid(value)) return
    remote = value
    usePrefs.getState().setTheme(value)
  }
  storage.onChanged?.addListener(onChanged)
  const unsubscribe = usePrefs.subscribe((state, previous) => {
    if (state.theme === previous.theme || state.theme === remote) return
    remote = state.theme
    void storage.local.set({ [THEME_KEY]: state.theme })
  })
  return () => {
    storage.onChanged?.removeListener(onChanged)
    unsubscribe()
  }
}
