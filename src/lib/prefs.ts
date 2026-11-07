import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"

import { safeStorage } from "@/lib/storage"

export type ThemePreference = "system" | "light" | "dark"
export type LanguagePreference = "system" | "zh" | "en"
/** File browser layout. `photos` is the justified media layout (owned by the media feature). */
export type ViewMode = "grid" | "list" | "photos"
export type SortField = "name" | "size" | "modified" | "type"
export type SortOrder = "asc" | "desc"
export type Density = "comfortable" | "compact"

export interface Prefs {
  theme: ThemePreference
  language: LanguagePreference
  view: ViewMode
  sort: SortField
  order: SortOrder
  density: Density
}

interface PrefsActions {
  setTheme: (theme: ThemePreference) => void
  setLanguage: (language: LanguagePreference) => void
  setView: (view: ViewMode) => void
  setSort: (sort: SortField, order?: SortOrder) => void
  setDensity: (density: Density) => void
}

/** Storage key; index.html reads `state.theme` from it before first paint. */
export const PREFS_STORAGE_KEY = "davflare.prefs"

export const DEFAULT_PREFS: Prefs = {
  theme: "system",
  language: "system",
  view: "grid",
  sort: "name",
  order: "asc",
  density: "comfortable",
}

export const usePrefs = create<Prefs & PrefsActions>()(
  persist(
    (set) => ({
      ...DEFAULT_PREFS,
      setTheme: (theme) => set({ theme }),
      setLanguage: (language) => set({ language }),
      setView: (view) => set({ view }),
      setSort: (sort, order) =>
        set((state) => ({
          sort,
          order:
            order ??
            (state.sort === sort
              ? state.order === "asc"
                ? "desc"
                : "asc"
              : "asc"),
        })),
      setDensity: (density) => set({ density }),
    }),
    {
      name: PREFS_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => safeStorage),
      partialize: ({ theme, language, view, sort, order, density }) => ({
        theme,
        language,
        view,
        sort,
        order,
        density,
      }),
    }
  )
)
