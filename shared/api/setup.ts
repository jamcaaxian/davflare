/**
 * Post-deploy health check (legacy contract: legacy/functions/api/_setup.ts, extended in v2).
 *
 * GET /api/setup   owner → 200 SetupResponse | 401 (tokens get 401)
 *
 * Every probe runs in-process (R2 round trip, a WebDAV PROPFIND through the Worker itself, MCP
 * `tools/list` with a short-lived probe token) and never throws: a failure becomes a red check with
 * a bilingual fix hint. Probe objects and the probe token are removed before the response.
 */
import type { FeatureFlags } from "./config"

/** Legacy ids first; v2 adds credentials, https and assets. */
export type SetupCheckId =
  | "r2"
  | "webdav"
  | "flags"
  | "sitesHost"
  | "mcp"
  | "credentials"
  | "https"
  | "assets"

/**
 * green = working · red = broken (fix it) · skipped = not applicable (switched off, nothing to test)
 * · warn (v2) = works, but worth a look (weak password, plain-HTTP dev server, slice not deployed).
 */
export type SetupCheckStatus = "green" | "red" | "skipped" | "warn"

export type SetupDocsSlug = "deploy" | "webdav" | "API" | "sites"

export interface LocalizedText {
  zh: string
  en: string
}

export interface SetupCheck {
  id: SetupCheckId
  status: SetupCheckStatus
  title: LocalizedText
  /** What was found and, unless green, how to fix it. Empty strings when there is nothing to add. */
  message: LocalizedText
  /** Repository doc that explains the fix (`docs/<slug>.md` / `docs/<slug>.zh-CN.md`). */
  docs?: SetupDocsSlug
  /** Present on the `flags` check. */
  flags?: FeatureFlags
  /** v2: wall time of the probe in milliseconds. */
  durationMs?: number
}

export interface SetupResponse {
  checks: SetupCheck[]
  /** No check is red (skipped and warn do not count against it). */
  allApplicableGreen: boolean
  /** Origin the drive was reached at, e.g. `https://drive.example.com`. */
  origin: string
  mcpUrl: string
  /** Cursor `mcp.json` snippet with a `<apiKey>` placeholder. */
  mcpJson: string
  /** v2 additions. */
  webdavUrl: string
  sitesHost: string | null
  checkedAt: string
}
