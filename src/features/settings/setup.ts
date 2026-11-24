import type { SetupCheck, SetupCheckStatus, SetupDocsSlug } from "@shared/api"

import type { Locale } from "@/lib/i18n/core"

const DOCS_BASE = "https://github.com/fanchenggang/Davflare/blob/main/docs"

/** Repository doc that explains a fix (`docs/<slug>.md`, `.zh-CN.md` for Chinese). */
export function setupDocsUrl(slug: SetupDocsSlug, locale: Locale): string {
  return `${DOCS_BASE}/${slug}${locale === "zh" ? ".zh-CN" : ""}.md`
}

/** Things to act on come first; what is fine (or not applicable) sinks. */
const ORDER: Record<SetupCheckStatus, number> = {
  red: 0,
  warn: 1,
  green: 2,
  skipped: 3,
}

export function sortChecks(checks: readonly SetupCheck[]): SetupCheck[] {
  return checks
    .map((check, index) => ({ check, index }))
    .sort(
      (a, b) =>
        ORDER[a.check.status] - ORDER[b.check.status] || a.index - b.index
    )
    .map(({ check }) => check)
}

export interface SetupSummary {
  red: number
  warn: number
  green: number
  skipped: number
  /** The headline state of the whole report. */
  overall: "ready" | "issues" | "warnings"
}

export function summarizeChecks(checks: readonly SetupCheck[]): SetupSummary {
  const count = { red: 0, warn: 0, green: 0, skipped: 0 }
  for (const check of checks) count[check.status]++
  return {
    ...count,
    overall: count.red > 0 ? "issues" : count.warn > 0 ? "warnings" : "ready",
  }
}
