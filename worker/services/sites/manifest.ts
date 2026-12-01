/**
 * Generated-site manifests and the serving policy they imply (legacy/functions/siteManifest.ts).
 *
 * A manifest lists the site-relative paths a publish wrote, so a republish deletes exactly those and
 * never touches the user's own files. Albums keep the legacy name `.davflare-album.json`; every
 * other kind uses `.davflare-manifest.json`; readers accept both and apply the stricter kind.
 * v2 adds optional `title` / `cover` (ignored by older readers).
 *
 * Serving policy: on a generated site, files a browser could execute (html/svg/xml/js) are served
 * as attachments with `CSP: sandbox`, except the generated index, the podcast feed and the docs
 * pages listed in the manifest. Plain static sites (no manifest) are never restricted.
 */
import type { ManifestSiteKind, SiteKind } from "@shared/api/sites"
import { isActiveSiteFile } from "@shared/sites/rules"
import { TtlCache } from "../../core/cache"

export const ALBUM_MANIFEST_NAME = ".davflare-album.json"
export const SITE_MANIFEST_NAME = ".davflare-manifest.json"
export const SITE_MANIFEST_NAMES = [
  SITE_MANIFEST_NAME,
  ALBUM_MANIFEST_NAME,
] as const
export const SITE_MANIFEST_MAX_ENTRIES = 4000

export type ManifestKind = ManifestSiteKind | "nav"

export function manifestNameFor(kind: ManifestKind): string {
  return kind === "album" ? ALBUM_MANIFEST_NAME : SITE_MANIFEST_NAME
}

export function isManifestName(rel: string): boolean {
  return (SITE_MANIFEST_NAMES as readonly string[]).includes(rel)
}

export function isSafeManifestRel(rel: string): boolean {
  if (
    !rel ||
    rel.length > 500 ||
    rel.startsWith("/") ||
    rel.includes("\\") ||
    rel.includes("\u0000")
  )
    return false
  if (rel.split("/").some((part) => !part || part === "." || part === ".."))
    return false
  return !rel.includes("_$flaredrive$")
}

export interface ParsedManifest {
  kind: string | null
  files: string[]
  title?: string
  cover?: string
}

export function parseSiteManifest(
  text: string,
  maxEntries = SITE_MANIFEST_MAX_ENTRIES
): ParsedManifest {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { kind: null, files: [] }
  }
  if (!data || typeof data !== "object" || Array.isArray(data))
    return { kind: null, files: [] }
  const record = data as {
    kind?: unknown
    files?: unknown
    title?: unknown
    cover?: unknown
  }
  const files: string[] = []
  const seen = new Set<string>()
  for (const item of Array.isArray(record.files) ? record.files : []) {
    if (typeof item !== "string" || !isSafeManifestRel(item) || seen.has(item))
      continue
    seen.add(item)
    files.push(item)
    if (files.length >= maxEntries) break
  }
  return {
    kind: typeof record.kind === "string" ? record.kind : null,
    files,
    ...(typeof record.title === "string" ? { title: record.title } : {}),
    ...(typeof record.cover === "string" && isSafeManifestRel(record.cover)
      ? { cover: record.cover }
      : {}),
  }
}

export function serializeSiteManifest(
  kind: ManifestKind,
  files: string[],
  extra: { title?: string; cover?: string | null } = {}
): string {
  return JSON.stringify({
    version: 1,
    kind,
    files,
    ...(extra.title ? { title: extra.title } : {}),
    ...(extra.cover ? { cover: extra.cover } : {}),
  })
}

const STRICTNESS: Record<string, number> = {
  docs: 1,
  album: 2,
  podcast: 2,
  downloads: 2,
  bookshelf: 2,
  nav: 2,
  dir: 3,
}

function stricterKind(a: string | null, b: string | null): string | null {
  if (!a) return b
  if (!b) return a
  return (STRICTNESS[a] ?? 4) >= (STRICTNESS[b] ?? 4) ? a : b
}

/** Unreadable manifests count as the strictest kind (fail closed: download rather than execute). */
function kindFromText(text: string): string {
  try {
    const data = JSON.parse(text) as { kind?: unknown } | null
    if (
      data &&
      typeof data === "object" &&
      typeof data.kind === "string" &&
      data.kind
    )
      return data.kind
  } catch {
    // fall through
  }
  return "dir"
}

/** Paths the previous publish owns: both manifests' entries plus the manifest files themselves. */
export async function loadOwnedSiteRels(
  bucket: R2Bucket,
  prefix: string
): Promise<string[]> {
  const owned = new Set<string>()
  for (const name of SITE_MANIFEST_NAMES) {
    const object = await bucket.get(`${prefix}${name}`)
    if (!object) continue
    owned.add(name)
    for (const rel of parseSiteManifest(await object.text()).files)
      owned.add(rel)
  }
  return [...owned]
}

/**
 * Written before anything is copied: from this moment the site is served as a generated site, so a
 * half-finished or abandoned publish never exposes executable files. Keeps a stricter existing kind.
 */
export async function writeEarlySiteManifest(
  bucket: R2Bucket,
  prefix: string,
  kind: ManifestKind,
  files: string[]
): Promise<void> {
  const name = manifestNameFor(kind)
  let effective: string = kind
  const existing = await bucket.get(`${prefix}${name}`)
  if (existing)
    effective = stricterKind(kindFromText(await existing.text()), kind) ?? kind
  const list = [...new Set([...files.filter(isSafeManifestRel), name])]
  await bucket.put(
    `${prefix}${name}`,
    JSON.stringify({ version: 1, kind: effective, files: list }),
    {
      httpMetadata: { contentType: "application/json; charset=utf-8" },
    }
  )
  invalidateServePolicy(prefix)
}

export interface SiteServePolicy {
  kind: string | null
  /** docs: generated pages (rendered inline). */
  docsPages: ReadonlySet<string>
  /** Newest manifest write; part of Last-Modified so rule changes defeat stale 304s. */
  updatedAt: Date | null
  title?: string
  cover?: string
}

const NO_PAGES: ReadonlySet<string> = new Set()
const policyCache = new TtlCache<string, SiteServePolicy>(10_000, 500)

export function invalidateServePolicy(prefix: string): void {
  policyCache.delete(prefix)
}

async function readServePolicy(
  bucket: R2Bucket,
  prefix: string
): Promise<SiteServePolicy> {
  try {
    const [generic, album] = await Promise.all([
      bucket.get(`${prefix}${SITE_MANIFEST_NAME}`),
      bucket.get(`${prefix}${ALBUM_MANIFEST_NAME}`),
    ])
    const times = [generic?.uploaded, album?.uploaded].filter(
      (value): value is Date => value instanceof Date
    )
    const updatedAt = times.length
      ? new Date(Math.max(...times.map((value) => value.getTime())))
      : null
    let kind: string | null = null
    let docsPages: ReadonlySet<string> = NO_PAGES
    let title: string | undefined
    let cover: string | undefined
    if (album) {
      const parsed = parseSiteManifest(await album.text())
      kind = "album"
      title = parsed.title
      cover = parsed.cover
    }
    if (generic) {
      const text = await generic.text()
      kind = stricterKind(kind, kindFromText(text))
      const parsed = parseSiteManifest(text)
      title ??= parsed.title
      cover ??= parsed.cover
      if (kind === "docs")
        docsPages = new Set(parsed.files.filter((rel) => /\.html?$/i.test(rel)))
    }
    return {
      kind,
      docsPages,
      updatedAt,
      ...(title ? { title } : {}),
      ...(cover ? { cover } : {}),
    }
  } catch {
    return { kind: "dir", docsPages: NO_PAGES, updatedAt: null }
  }
}

export function loadServePolicy(
  bucket: R2Bucket,
  prefix: string
): Promise<SiteServePolicy> {
  return policyCache.getOrLoad(prefix, () => readServePolicy(bucket, prefix))
}

/** Public kind for listings: manifest kind, or "static" when there is none. */
export function siteKindOf(policy: SiteServePolicy): SiteKind {
  const kind = policy.kind
  return kind === "album" ||
    kind === "dir" ||
    kind === "docs" ||
    kind === "podcast" ||
    kind === "downloads" ||
    kind === "bookshelf" ||
    kind === "nav"
    ? kind
    : kind
      ? "dir"
      : "static"
}

/** Must this site-relative path be served as a download (see the module comment)? */
export function siteFileForcesDownload(
  kind: string | null,
  rel: string,
  docsPages?: ReadonlySet<string>
): boolean {
  if (!kind || rel === "index.html") return false
  if (kind === "podcast" && rel === "feed.xml") return false
  if (!isActiveSiteFile(rel)) return false
  if (kind === "docs" && /\.html?$/i.test(rel) && docsPages?.has(rel))
    return false
  return true
}
