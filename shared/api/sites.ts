/**
 * Sites — `/api/sites` plus hosting on SITES_HOST and custom domains.
 * Legacy contract: legacy/functions/api/sites.ts, _sites.ts, sitePublish.ts, docs/sites.md.
 *
 * GET    /api/sites[?stats=1[&slug=]]                → SitesListResponse
 * GET    /api/sites?check=<slug>                     → SiteCheckResponse (publish pre-flight)
 * POST   /api/sites { slug, spa?, password?, hostname? }  → SiteConfigResponse (404 when the site is empty)
 * POST   /api/sites { slug, source }                 → PublishFolderResponse (folder → plain static site)
 * POST   /api/sites { slug, nav|album|podcast|downloads|bookshelf } → GeneratedPublishResponse
 * POST   /api/sites { slug, dir:  { phase: plan|copy|finish, … } }       → batched public directory
 * POST   /api/sites { slug, docs: { phase: plan|put|copy|finish, … } }   → batched docs site
 * POST   /api/sites { slug, prepareStatic: true }    → PrepareStaticResponse (v2: before a zip deploy)
 * DELETE /api/sites?slug=[&purge=1]                  → DeleteSiteResponse (purge also drops config + domain)
 *
 * Auth: owner (session/Basic) or a token with scope "api"; mutations need a writable principal
 * and tokens with a `root` must cover `sites/{slug}` and every source. Publishing needs the
 * `sites` feature flag (404 otherwise). Errors keep the legacy plain-text messages.
 */

/** "static" = no manifest (folder publish, zip deploy, hand-made files). */
export type SiteKind =
  | "static"
  | "nav"
  | "album"
  | "dir"
  | "docs"
  | "podcast"
  | "downloads"
  | "bookshelf"

/** Kinds that write a manifest (`.davflare-manifest.json` / legacy `.davflare-album.json`). */
export type ManifestSiteKind =
  "album" | "dir" | "docs" | "podcast" | "downloads" | "bookshelf"

export type SiteLang = "zh" | "en"

export interface SiteStats {
  objects: number
  size: number
  cachedAt: string
  /** The scan hit its cap; the numbers are lower bounds. */
  truncated?: boolean
}

export interface SiteSummary {
  slug: string
  spa: boolean
  passwordProtected: boolean
  hostname: string | null
  stats: SiteStats | null
  /** v2: what the site is (from its manifest; "nav" sites have none and report "static"). */
  kind?: SiteKind
  /** v2: drive folder the site was last published from. */
  source?: string | null
  /** v2: page title recorded at publish time. */
  title?: string | null
  /** v2: site-relative path of a cover image (album photo, bookshelf cover). */
  cover?: string | null
  /** v2: ISO time of the last publish (manifest write), when known. */
  updatedAt?: string | null
}

export interface SitesListResponse {
  sitesHost: string | null
  sites: SiteSummary[]
}

export interface SiteCheckResponse {
  slug: string
  exists: boolean
  kind: SiteKind | null
  source: string | null
}

export interface SiteConfigRequest {
  slug: string
  spa?: boolean
  /** Non-empty sets, `null`/`""` clears, absent keeps. Never echoed back. */
  password?: string | null
  /** Non-empty sets, `null`/`""` clears, absent keeps. */
  hostname?: string | null
}

export interface SiteConfigResponse {
  slug: string
  spa: boolean
  passwordProtected: boolean
  hostname: string | null
}

export interface PublishFolderResponse {
  slug: string
  source: string
  copied: number
  sitesHost: string | null
}

export interface NavGroupPayload {
  name: string
  links: { title: string; href: string }[]
}

export interface NavPayload {
  lang?: SiteLang
  title?: string
  groups: NavGroupPayload[]
}

export interface AlbumPayload {
  lang?: SiteLang
  title?: string
  /** Drive keys of the photos (non-images are skipped). */
  files: string[]
  /**
   * v2: also publish the original files (download links in the lightbox). Default false: the
   * album serves web-sized renditions only, so originals (and their EXIF/GPS) stay private.
   */
  includeOriginals?: boolean
}

export interface PodcastPayload {
  lang?: SiteLang
  title?: string
  description?: string
  files: string[]
}

export interface DownloadsPayload {
  lang?: SiteLang
  title?: string
  files: string[]
  /** README.md shown as release notes. */
  readmeKey?: string
}

export interface BookshelfPayload {
  lang?: SiteLang
  title?: string
  files: string[]
}

export interface GeneratedPublishResponse {
  slug: string
  kind: SiteKind
  copied: number
  bytes?: number
  /** nav: number of links. */
  count?: number
  /** podcast: feed file name (`feed.xml`). */
  feed?: string
  /** v2: inputs that were not publishable (e.g. HEIC without a rendition). */
  skipped?: number
  sitesHost: string | null
}

export type DirPublishBody =
  | { phase: "plan"; source: string; lang?: SiteLang; title?: string }
  | { phase: "copy"; planId: string; files: string[] }
  | { phase: "finish"; planId: string }

export interface DirPlanResponse {
  slug: string
  kind: "dir"
  planId: string
  total: number
  bytes: number
  subdirs: number
  /** Target names, in order; send them back in `copy` batches of ≤ batchMax. */
  files: string[]
  batchMax: number
}

export interface BatchCopyResponse {
  slug: string
  copied: number
  done: number
  total: number
}

export type DocsPublishBody =
  | {
      phase: "plan"
      pages: string[]
      images?: string[]
      sources: string[]
      lang?: SiteLang
      title?: string
    }
  | { phase: "put"; planId: string; pages: { name: string; html: string }[] }
  | { phase: "copy"; planId: string; files: string[] }
  | { phase: "finish"; planId: string }

export interface DocsPlanResponse {
  slug: string
  kind: "docs"
  planId: string
  /** Allocated page names, aligned with the requested `pages`. */
  pages: string[]
  /** Allocated `assets/…` targets, aligned with the requested `images`. */
  images: string[]
  total: number
  bytes: number
  batchMax: number
  pageMaxBytes: number
}

export interface DocsPutResponse {
  slug: string
  written: number
  done: number
  total: number
}

export interface PublishFinishResponse {
  slug: string
  kind: "dir" | "docs"
  copied: number
  bytes: number
  sitesHost: string | null
}

export interface PrepareStaticResponse {
  slug: string
  /** Generated files and manifests removed. */
  removed: number
}

export interface DeleteSiteResponse {
  slug: string
  deleted: number
}

/** POST /api/sites body (exactly one action besides `slug`). */
export interface SitesPostBody extends Partial<
  Omit<SiteConfigRequest, "slug">
> {
  slug: string
  source?: string
  nav?: NavPayload
  album?: AlbumPayload
  podcast?: PodcastPayload
  downloads?: DownloadsPayload
  bookshelf?: BookshelfPayload
  dir?: DirPublishBody
  docs?: DocsPublishBody
  prepareStatic?: boolean
}
