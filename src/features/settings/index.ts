import { createDialogStore } from "@/lib/dialog-store"

/**
 * Settings — public surface.
 *
 * Sections are addressed by `/settings/<section>`; `SETTINGS_SECTIONS` is the source of truth for
 * the section nav (desktop sidebar, mobile list). The setup check lives at /setup.
 */
export const SETTINGS_SECTIONS = [
  "appearance",
  "features",
  "access",
  "webdav",
  "sessions",
  "integrations",
  "about",
] as const

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]

export function isSettingsSection(value: unknown): value is SettingsSection {
  return (
    typeof value === "string" &&
    (SETTINGS_SECTIONS as readonly string[]).includes(value)
  )
}

export type TokenPurpose = "api" | "mcp" | "device"

/**
 * "New access token" wizard. Mounted by the Access section; open it from anywhere (WebDAV page,
 * integrations, the command palette) and navigate to `/settings/access`.
 */
export const tokenWizard = createDialogStore<{ purpose?: TokenPurpose }>()

/** Compact folder chooser (breadcrumb + subfolders); shared with the sites publish dialog. */
export { FolderPicker } from "./components/FolderPicker"
