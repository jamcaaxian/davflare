import type { SiteSummary } from "@shared/api"

import { SITE_KINDS } from "./kinds"

export type KindFilter = "all" | (typeof SITE_KINDS)[number]

export function siteKind(site: Pick<SiteSummary, "kind">) {
  return site.kind ?? "static"
}

/** Search matches the slug, title, custom domain and source folder. */
export function filterSites(
  sites: readonly SiteSummary[],
  query: string,
  kind: KindFilter
): SiteSummary[] {
  const needle = query.trim().toLowerCase()
  return sites.filter((site) => {
    if (kind !== "all" && siteKind(site) !== kind) return false
    if (!needle) return true
    return [site.slug, site.title, site.hostname, site.source].some((value) =>
      value?.toLowerCase().includes(needle)
    )
  })
}

/** Kinds that exist in the list, in display order (the filter only offers those). */
export function kindsPresent(
  sites: readonly SiteSummary[]
): (typeof SITE_KINDS)[number][] {
  const present = new Set(sites.map(siteKind))
  return SITE_KINDS.filter((kind) => present.has(kind))
}

/** Newest publish first, then by slug. */
export function sortSites(sites: readonly SiteSummary[]): SiteSummary[] {
  return [...sites].sort((a, b) => {
    const left = a.updatedAt ?? ""
    const right = b.updatedAt ?? ""
    if (left !== right) return left < right ? 1 : -1
    return a.slug.localeCompare(b.slug)
  })
}
