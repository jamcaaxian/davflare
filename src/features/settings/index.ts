/**
 * Settings — public surface.
 *
 * Sections are addressed by `/settings/<section>`; `SETTINGS_SECTIONS` is the source of truth for
 * the section nav. TODO(wave2:settings): implement every section except "appearance" (done here):
 * features (PATCH /api/config), access (tokens + device WebDAV credentials, /api/keys), sessions
 * (+ passkeys), webdav (URL, client recipes), integrations (MCP export, image-host clients, backup
 * cron, mobile upload, Obsidian, agents skill). The setup check lives at /setup.
 */
export const SETTINGS_SECTIONS = [
  "appearance",
  "features",
  "access",
  "sessions",
  "webdav",
  "integrations",
] as const

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]

export function isSettingsSection(value: unknown): value is SettingsSection {
  return typeof value === "string" && (SETTINGS_SECTIONS as readonly string[]).includes(value)
}
