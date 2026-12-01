import type { SiteCheckResponse, SiteKind } from "@shared/api"
import { isValidSiteSlug, suggestSiteSlug } from "@shared/sites/rules"

export { isValidSiteSlug, suggestSiteSlug }

export function normalizeSlug(raw: string): string {
  return raw.trim().toLowerCase()
}

export type SlugProblem = "empty" | "invalid"

/** Format check only (is it a legal `[a-z0-9][a-z0-9-]{0,62}`?). */
export function slugProblem(raw: string): SlugProblem | null {
  const slug = normalizeSlug(raw)
  if (!slug) return "empty"
  return isValidSiteSlug(slug) ? null : "invalid"
}

/** A fallback so a folder with a non-latin name still gets a legal suggestion. */
export function suggestSlugFor(name: string, fallback: string): string {
  return suggestSiteSlug(name) || fallback
}

/**
 * What an existing site at the same slug means for this publish:
 * - `kind`: another kind of site lives there (its index page / same-named files are replaced);
 * - `source`: the same kind, but published from another folder;
 * - `static`: a plain site of unknown origin gets same-named files overwritten.
 * Generated kinds (album, docs, podcast, downloads, bookshelf) republish over their own files,
 * so a repeat is silent.
 */
export type SlugConflict =
  | { type: "kind"; existing: SiteKind | null }
  | { type: "source"; source: string }
  | { type: "static" }

const SELF_REPLACING: ReadonlySet<SiteKind> = new Set([
  "album",
  "docs",
  "podcast",
  "downloads",
  "bookshelf",
])

export function slugConflict(
  check: Pick<SiteCheckResponse, "exists" | "kind" | "source">,
  kind: SiteKind,
  source: string | null
): SlugConflict | null {
  if (!check.exists) return null
  // The server reports nav pages as plain sites, so a nav page cannot tell its own republish from
  // a hand-made site: both replace index.html, and asking once is the safe answer.
  if (kind === "nav") return { type: "kind", existing: check.kind }
  if (check.kind !== kind) return { type: "kind", existing: check.kind }
  if (SELF_REPLACING.has(kind)) return null
  if (check.source && source && check.source === source) return null
  if (check.source && source && check.source !== source)
    return { type: "source", source: check.source }
  return kind === "static" ? { type: "static" } : null
}

/** Folder keys come with or without a trailing slash; the API wants neither. */
export function sourceKey(key: string): string {
  return key.replace(/^\/+|\/+$/g, "")
}
