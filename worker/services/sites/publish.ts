/**
 * Single-request publishes: folder → static site, zip-deploy reset, nav, album, podcast, downloads,
 * bookshelf. Request/response shapes and error messages follow legacy/functions/api/sites.ts.
 */
import type {
  GeneratedPublishResponse,
  ManifestSiteKind,
  PrepareStaticResponse,
  PublishFolderResponse,
  SiteLang,
} from "@shared/api/sites"
import { R2_KEYS, SITES_PREFIX } from "@shared/constants"
import {
  basename,
  normalizeFileKey,
  normalizeKey,
  parentKey,
  splitNameExt,
} from "@shared/paths"
import { label } from "@shared/sites/labels"
import {
  isAlbumCandidate,
  isBookName,
  isDownloadsAssetName,
  isMediaName,
  isReadmeName,
  isRenditionOnlyName,
  SITE_LIMITS,
  SITE_NAV_MAX_LINKS,
  siteLang,
  siteMimeType,
} from "@shared/sites/rules"
import type { PhotoIndexFile } from "@shared/api/photos"
import { mapLimit } from "../../core/concurrency"
import { expectKey } from "../../core/http"
import {
  isDirectoryMarker,
  isValidThumbnailDigest,
  Storage,
  thumbnailObjectKey,
} from "../../core/storage"
import type { Env } from "../../env"
import {
  type AlbumPhoto,
  type NavGroup,
  renderAlbumPage,
  renderBookshelfPage,
  renderDownloadsPage,
  renderNavPage,
  renderPodcastPage,
} from "../../pages/sites/pages"
import {
  PODCAST_FEED_NAME,
  renderPodcastFeed,
  renderReleaseNotes,
  sitePublicBase,
} from "../../pages/sites/text"
import { mediaFor, readPhotoIndex } from "../photos/index-file"
import { ensureCacheEpoch, recordSiteSource } from "./config"
import {
  allocateSiteNames,
  blockedNames,
  deleteSiteKeys,
  staleRels,
} from "./files"
import {
  invalidateServePolicy,
  isManifestName,
  SITE_MANIFEST_NAMES,
} from "./manifest"
import {
  commitSite,
  type CopyJob,
  copyIntoSite,
  fail,
  headAll,
  openSite,
  requireSitesEnabled,
  sitesHostOf,
  sitePublishPlanKey,
  writeEarlySiteManifest,
  writeGenerated,
} from "./publish-core"

const HTML = "text/html; charset=utf-8"
const MAX_INPUT_FILES = 5000

/* ---------------------------------------------------------------------------------------------- */
/* Input helpers                                                                                  */

function payload(raw: unknown, bad: string): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw fail(400, bad)
  return raw as Record<string, unknown>
}

function fileKeys(raw: unknown, bad: string): string[] {
  if (!Array.isArray(raw) || raw.length > MAX_INPUT_FILES) throw fail(400, bad)
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item !== "string") throw fail(400, bad)
    seen.add(expectKey(normalizeFileKey(item)))
  }
  return [...seen]
}

function titleOf(raw: unknown, fallback: string): string {
  const title = typeof raw === "string" ? raw.trim() : ""
  return (title || fallback).slice(0, 200)
}

const LIMIT_MESSAGES: Record<
  Exclude<ManifestSiteKind, "dir" | "docs">,
  [string, string, string]
> = {
  album: [
    "no album images",
    "album image limit exceeded",
    "album size limit exceeded",
  ],
  podcast: [
    "no podcast media",
    "podcast episode limit exceeded",
    "podcast size limit exceeded",
  ],
  downloads: [
    "no downloads assets",
    "downloads file limit exceeded",
    "downloads size limit exceeded",
  ],
  bookshelf: [
    "no bookshelf assets",
    "bookshelf file limit exceeded",
    "bookshelf size limit exceeded",
  ],
}

function enforceCount(kind: keyof typeof LIMIT_MESSAGES, count: number): void {
  const [none, tooMany] = LIMIT_MESSAGES[kind]
  if (count <= 0) throw fail(400, none)
  if (count > SITE_LIMITS[kind].files)
    throw fail(400, `${tooMany}: ${count} > ${SITE_LIMITS[kind].files}`)
}

function enforceBytes(kind: keyof typeof LIMIT_MESSAGES, bytes: number): void {
  if (bytes > SITE_LIMITS[kind].bytes)
    throw fail(
      400,
      `${LIMIT_MESSAGES[kind][2]}: ${bytes} > ${SITE_LIMITS[kind].bytes}`
    )
}

function encodePath(rel: string): string {
  return rel.split("/").map(encodeURIComponent).join("/")
}

function isoOf(date: Date | undefined): string {
  return date instanceof Date && Number.isFinite(date.getTime())
    ? date.toISOString()
    : new Date(0).toISOString()
}

/** Visible files of the publish, sorted by name, names allocated at the site root. */
async function allocateTopLevel(
  env: Env,
  site: Awaited<ReturnType<typeof openSite>>,
  names: string[],
  bad: string
): Promise<string[]> {
  const allocated = allocateSiteNames(
    names,
    await blockedNames(env.BUCKET, site.prefix, site.owned)
  )
  if (!allocated) throw fail(400, bad)
  return allocated
}

/* ---------------------------------------------------------------------------------------------- */
/* Folder → plain static site, and the zip-deploy reset                                          */

/** Copy a drive folder onto `sites/{slug}/` (the CLI, MCP `publish_site` and the web UI share this). */
export async function publishFolderAsSite(
  env: Env,
  input: { slug: string; source: string }
): Promise<PublishFolderResponse> {
  return (await publishFolderAsSiteDetailed(env, input)).response
}

/** publishFolderAsSite plus every copied file as full keys (MCP `publish_site` reports them). */
export async function publishFolderAsSiteDetailed(
  env: Env,
  input: { slug: string; source: string }
): Promise<{
  response: PublishFolderResponse
  files: Array<{ from: string; to: string }>
}> {
  await requireSitesEnabled(env)
  const source = expectKey(normalizeKey(input.source))
  const target = `${SITES_PREFIX}${input.slug}`
  if (source === target || source.startsWith(`${target}/`))
    throw fail(400, "source cannot be the target site folder")
  const storage = new Storage(env.BUCKET)
  if ((await storage.stat(source))?.kind !== "dir")
    throw fail(404, "source folder not found")
  const descendants = await storage.collectTree(source)
  const site = await openSite(env, input.slug)
  const jobs: CopyJob[] = []
  for (const object of descendants) {
    if (isDirectoryMarker(object)) continue
    const rel = object.key.slice(source.length + 1)
    // A manifest at the folder root would turn the plain site into a generated one.
    if (!rel || isManifestName(rel)) continue
    jobs.push({ from: object.key, to: rel, size: object.size })
  }
  await copyIntoSite(env, site.prefix, jobs, "source file missing")
  const written = new Set(jobs.map((job) => job.to))
  await deleteSiteKeys(
    env,
    site.prefix,
    staleRels(site.owned, written).map((rel) => `${site.prefix}${rel}`)
  )
  await env.BUCKET.delete([
    ...SITE_MANIFEST_NAMES.map((name) => `${site.prefix}${name}`),
    sitePublishPlanKey(input.slug),
  ])
  invalidateServePolicy(site.prefix)
  // Rules changed (generated → plain): Last-Modified must move forward so no stale 304 survives.
  const hadManifest = site.manifestOwned.some(isManifestName)
  await recordSiteSource(
    env.BUCKET,
    input.slug,
    source,
    hadManifest ? { policyAt: new Date() } : {}
  )
  return {
    response: {
      slug: input.slug,
      source,
      copied: jobs.length,
      sitesHost: sitesHostOf(env),
    },
    files: jobs.map((job) => ({
      from: job.from,
      to: `${site.prefix}${job.to}`,
    })),
  }
}

/**
 * Before files are uploaded straight into `sites/{slug}/` (zip deploy): remove what a generated
 * publish wrote and its manifests, so the uploads are served as a plain static site and no copied
 * file becomes executable.
 */
export async function prepareStaticSite(
  env: Env,
  slug: string
): Promise<PrepareStaticResponse> {
  await requireSitesEnabled(env)
  const site = await openSite(env, slug)
  const removed = await deleteSiteKeys(
    env,
    site.prefix,
    staleRels(site.owned, new Set()).map((rel) => `${site.prefix}${rel}`)
  )
  await env.BUCKET.delete([
    ...SITE_MANIFEST_NAMES.map((name) => `${site.prefix}${name}`),
    sitePublishPlanKey(slug),
  ])
  invalidateServePolicy(site.prefix)
  if (site.manifestOwned.some(isManifestName))
    await recordSiteSource(env.BUCKET, slug, null, { policyAt: new Date() })
  return { slug, removed }
}

/* ---------------------------------------------------------------------------------------------- */
/* Nav                                                                                            */

export function parseNavPayload(raw: unknown): {
  lang: SiteLang
  title: string
  groups: NavGroup[]
  count: number
} {
  const body = payload(raw, "bad nav")
  const lang = siteLang(body.lang)
  if (!Array.isArray(body.groups)) throw fail(400, "bad nav")
  if (body.groups.length > SITE_NAV_MAX_LINKS) {
    throw fail(
      400,
      `bookmark limit exceeded: ${body.groups.length} > ${SITE_NAV_MAX_LINKS}`
    )
  }
  const groups: NavGroup[] = []
  let count = 0
  for (const groupRaw of body.groups) {
    const group = payload(groupRaw, "bad nav")
    if (typeof group.name !== "string" || !Array.isArray(group.links))
      throw fail(400, "bad nav")
    const links: NavGroup["links"] = []
    for (const linkRaw of group.links) {
      const link = payload(linkRaw, "bad nav")
      if (typeof link.title !== "string" || typeof link.href !== "string")
        throw fail(400, "bad nav")
      const href = link.href.trim().slice(0, 4000)
      if (!href) continue
      links.push({ title: link.title.trim().slice(0, 500) || href, href })
      count += 1
      if (count > SITE_NAV_MAX_LINKS)
        throw fail(
          400,
          `bookmark limit exceeded: ${count} > ${SITE_NAV_MAX_LINKS}`
        )
    }
    if (links.length)
      groups.push({
        name: group.name.trim().slice(0, 300) || label(lang, "navUnfiled"),
        links,
      })
  }
  if (count <= 0) throw fail(400, "no bookmarks")
  return { lang, title: titleOf(body.title, label(lang, "nav")), groups, count }
}

export async function publishNav(
  env: Env,
  slug: string,
  raw: unknown
): Promise<GeneratedPublishResponse> {
  await requireSitesEnabled(env)
  const nav = parseNavPayload(raw)
  const site = await openSite(env, slug)
  await writeEarlySiteManifest(env.BUCKET, site.prefix, "nav", [
    ...site.owned,
    "index.html",
  ])
  await writeGenerated(env, site.prefix, [
    { rel: "index.html", body: renderNavPage(nav), contentType: HTML },
  ])
  await commitSite(env, site, "nav", ["index.html"], { title: nav.title })
  await recordSiteSource(env.BUCKET, slug, null)
  return {
    slug,
    kind: "nav",
    copied: 1,
    count: nav.count,
    sitesHost: sitesHostOf(env),
  }
}

/* ---------------------------------------------------------------------------------------------- */
/* Album — web renditions (v2 thumbnails) instead of originals                                   */

function renditionKey(etag: string, size: "grid" | "view"): string {
  return `${R2_KEYS.thumbsV2}${etag}/${size}.webp`
}

function renditionDims(
  object: R2Object | null | undefined
): { w: number; h: number } | null {
  const meta = object?.customMetadata ?? {}
  const w = Number(meta.w ?? meta.width)
  const h = Number(meta.h ?? meta.height)
  return w > 0 && h > 0 ? { w, h } : null
}

function renditionExt(object: R2Object): string {
  const type = object.httpMetadata?.contentType ?? ""
  return type.includes("jpeg")
    ? "jpg"
    : type.includes("png")
      ? "png"
      : type.includes("avif")
        ? "avif"
        : "webp"
}

interface AlbumPlan {
  key: string
  head: R2Object
  view: R2Object | null
  grid: R2Object | null
  dims: { w: number; h: number } | null
  taken?: string
}

export async function publishAlbum(
  env: Env,
  slug: string,
  raw: unknown
): Promise<GeneratedPublishResponse> {
  await requireSitesEnabled(env)
  const body = payload(raw, "bad album")
  const lang = siteLang(body.lang)
  const title = titleOf(body.title, label(lang, "album"))
  const includeOriginals = body.includeOriginals === true
  const keys = fileKeys(body.files, "bad album").filter((key) =>
    isAlbumCandidate(basename(key))
  )
  enforceCount("album", keys.length)
  const heads = await headAll(env, keys, "album file not found")

  const indexes = new Map<string, Promise<PhotoIndexFile | null>>()
  const planned = await mapLimit(
    keys,
    6,
    async (key, index): Promise<AlbumPlan | null> => {
      const head = heads[index]!
      if (isDirectoryMarker(head)) return null
      const [view, grid] = await Promise.all([
        env.BUCKET.head(renditionKey(head.etag, "view")),
        env.BUCKET.head(renditionKey(head.etag, "grid")),
      ])
      const dir = parentKey(key)
      if (!indexes.has(dir)) indexes.set(dir, readPhotoIndex(env.BUCKET, dir))
      const media = mediaFor(await indexes.get(dir)!, basename(key), head.etag)
      const dims =
        renditionDims(grid) ??
        renditionDims(view) ??
        (media ? { w: media.w, h: media.h } : null)
      return {
        key,
        head,
        view,
        grid,
        dims,
        ...(media?.taken ? { taken: media.taken } : {}),
      }
    }
  )

  // Photos browsers cannot show (HEIC) are publishable only through a rendition.
  const usable = planned.filter((plan): plan is AlbumPlan => {
    if (!plan) return false
    return !isRenditionOnlyName(plan.key) || Boolean(plan.view || plan.grid)
  })
  const skipped = planned.filter(Boolean).length - usable.length
  enforceCount("album", usable.length)

  const site = await openSite(env, slug)
  const blocked = new Set<string>()
  for (const dir of ["photos", "thumbs", "originals"]) {
    for (const name of await blockedNames(
      env.BUCKET,
      site.prefix,
      site.owned,
      dir
    ))
      blocked.add(splitNameExt(name).stem.toLowerCase())
  }
  const stems = allocateSiteNames(
    usable.map((plan) => splitNameExt(basename(plan.key)).stem || "photo"),
    blocked
  )
  if (!stems) throw fail(400, "bad album")

  const jobs: CopyJob[] = []
  const layout = usable.map((plan, index) => {
    const stem = stems[index]!
    const ext =
      splitNameExt(basename(plan.key)).ext.slice(1).toLowerCase() || "jpg"
    const original = `originals/${stem}.${ext}`
    const hasRenditions = Boolean(plan.view && plan.grid)
    const viewObject = plan.view ?? plan.grid
    const gridObject = plan.grid ?? plan.view
    const useRenditions = hasRenditions || isRenditionOnlyName(plan.key)
    const view =
      useRenditions && viewObject
        ? `photos/${stem}.${renditionExt(viewObject)}`
        : original
    const thumb =
      useRenditions && gridObject
        ? `thumbs/${stem}.${renditionExt(gridObject)}`
        : original
    if (useRenditions && viewObject)
      jobs.push({
        from: viewObject.key,
        to: view,
        size: viewObject.size,
        contentType: siteMimeType(view),
      })
    if (useRenditions && gridObject && thumb !== view) {
      jobs.push({
        from: gridObject.key,
        to: thumb,
        size: gridObject.size,
        contentType: siteMimeType(thumb),
      })
    }
    const publishOriginal =
      !useRenditions || (includeOriginals && !isRenditionOnlyName(plan.key))
    if (publishOriginal)
      jobs.push({
        from: plan.key,
        to: original,
        size: plan.head.size,
        contentType: siteMimeType(original),
      })
    return {
      plan,
      view,
      thumb,
      original: publishOriginal ? original : undefined,
    }
  })
  const bytes = jobs.reduce((sum, job) => sum + job.size, 0)
  enforceBytes("album", bytes)

  await writeEarlySiteManifest(env.BUCKET, site.prefix, "album", [
    ...site.owned,
    ...jobs.map((job) => job.to),
    "index.html",
  ])
  const outcomes = await copyIntoSite(
    env,
    site.prefix,
    jobs,
    "album file not found"
  )
  const versioned = (rel: string) =>
    `${encodePath(rel)}?v=${encodeURIComponent(outcomes.get(rel)?.etag ?? "")}`
  const photos: AlbumPhoto[] = layout.map(
    ({ plan, view, thumb, original }) => ({
      name: splitNameExt(basename(plan.key)).stem || basename(plan.key),
      src: versioned(view),
      thumb: versioned(thumb),
      w: plan.dims?.w ?? 3,
      h: plan.dims?.h ?? 2,
      ...(original && original !== view
        ? { original: encodePath(original) }
        : {}),
      ...(plan.taken ? { taken: plan.taken } : {}),
    })
  )
  await writeGenerated(env, site.prefix, [
    {
      rel: "index.html",
      body: renderAlbumPage({ lang, title, photos }),
      contentType: HTML,
    },
  ])
  await commitSite(
    env,
    site,
    "album",
    [...jobs.map((job) => job.to), "index.html"],
    { title, cover: layout[0]?.thumb ?? null }
  )
  await recordSiteSource(env.BUCKET, slug, null)
  await ensureCacheEpoch(env.BUCKET, slug)
  return {
    slug,
    kind: "album",
    copied: usable.length,
    bytes,
    ...(skipped ? { skipped } : {}),
    sitesHost: sitesHostOf(env),
  }
}

/* ---------------------------------------------------------------------------------------------- */
/* Podcast, downloads, bookshelf                                                                  */

interface Sized {
  key: string
  name: string
  head: R2Object
}

async function sizedFiles(
  env: Env,
  keys: string[],
  missing: string
): Promise<Sized[]> {
  const heads = await headAll(env, keys, missing)
  return keys
    .map((key, index) => ({ key, name: basename(key), head: heads[index]! }))
    .filter((file) => !isDirectoryMarker(file.head))
}

export async function publishPodcast(
  env: Env,
  slug: string,
  raw: unknown
): Promise<GeneratedPublishResponse> {
  await requireSitesEnabled(env)
  const body = payload(raw, "bad podcast")
  const lang = siteLang(body.lang)
  const title = titleOf(body.title, label(lang, "podcast"))
  const description =
    typeof body.description === "string"
      ? body.description.trim().slice(0, 1000)
      : ""
  const keys = fileKeys(body.files, "bad podcast").filter((key) =>
    isMediaName(basename(key))
  )
  enforceCount("podcast", keys.length)
  const files = (await sizedFiles(env, keys, "podcast file not found")).sort(
    (a, b) =>
      b.head.uploaded.getTime() - a.head.uploaded.getTime() ||
      a.name.localeCompare(b.name)
  )
  enforceCount("podcast", files.length)
  const bytes = files.reduce((sum, file) => sum + file.head.size, 0)
  enforceBytes("podcast", bytes)

  const site = await openSite(env, slug)
  const names = await allocateTopLevel(
    env,
    site,
    files.map((file) => file.name),
    "bad podcast"
  )
  const jobs: CopyJob[] = files.map((file, index) => ({
    from: file.key,
    to: names[index]!,
    size: file.head.size,
    contentType: siteMimeType(names[index]!),
  }))
  await writeEarlySiteManifest(env.BUCKET, site.prefix, "podcast", [
    ...site.owned,
    ...names,
    "index.html",
    PODCAST_FEED_NAME,
  ])
  await copyIntoSite(env, site.prefix, jobs, "podcast file not found")

  const sitesHost = sitesHostOf(env)
  const base = sitePublicBase(sitesHost, slug)
  const episodes = files.map((file, index) => {
    const name = names[index]!
    return {
      name,
      size: file.head.size,
      uploaded: isoOf(file.head.uploaded),
      contentType: siteMimeType(name),
      url: base
        ? `${base}/${encodeURIComponent(name)}`
        : encodeURIComponent(name),
    }
  })
  const feedHref = base ? `${base}/${PODCAST_FEED_NAME}` : PODCAST_FEED_NAME
  await writeGenerated(env, site.prefix, [
    {
      rel: "index.html",
      body: renderPodcastPage({ lang, title, description, feedHref, episodes }),
      contentType: HTML,
    },
    {
      rel: PODCAST_FEED_NAME,
      body: renderPodcastFeed({ lang, title, description, base, episodes }),
      contentType: "application/rss+xml; charset=utf-8",
    },
  ])
  await commitSite(
    env,
    site,
    "podcast",
    [...names, "index.html", PODCAST_FEED_NAME],
    { title }
  )
  await recordSiteSource(env.BUCKET, slug, null)
  return {
    slug,
    kind: "podcast",
    copied: names.length,
    bytes,
    feed: PODCAST_FEED_NAME,
    sitesHost,
  }
}

const README_MAX_READ = 400_000

export async function publishDownloads(
  env: Env,
  slug: string,
  raw: unknown
): Promise<GeneratedPublishResponse> {
  await requireSitesEnabled(env)
  const body = payload(raw, "bad downloads")
  const lang = siteLang(body.lang)
  const title = titleOf(body.title, label(lang, "downloads"))
  const keys = fileKeys(body.files, "bad downloads").filter((key) =>
    isDownloadsAssetName(basename(key))
  )
  enforceCount("downloads", keys.length)

  let notesHtml: string | null = null
  const readmeRaw =
    typeof body.readmeKey === "string" ? body.readmeKey.trim() : ""
  if (readmeRaw) {
    const readmeKey = expectKey(normalizeFileKey(readmeRaw))
    const readme = await env.BUCKET.get(readmeKey, {
      range: { offset: 0, length: README_MAX_READ },
    })
    if (!readme) throw fail(404, "downloads readme not found")
    if (isDirectoryMarker(readme)) throw fail(400, "bad downloads")
    if (!isReadmeName(basename(readmeKey)))
      throw fail(400, "bad downloads readme")
    notesHtml = renderReleaseNotes(await readme.text())
  }

  const files = (await sizedFiles(env, keys, "downloads file not found")).sort(
    (a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key)
  )
  enforceCount("downloads", files.length)
  const bytes = files.reduce((sum, file) => sum + file.head.size, 0)
  enforceBytes("downloads", bytes)

  const site = await openSite(env, slug)
  const names = await allocateTopLevel(
    env,
    site,
    files.map((file) => file.name),
    "bad downloads"
  )
  const jobs: CopyJob[] = files.map((file, index) => ({
    from: file.key,
    to: names[index]!,
    size: file.head.size,
    contentType: siteMimeType(names[index]!),
    hash: true,
  }))
  await writeEarlySiteManifest(env.BUCKET, site.prefix, "downloads", [
    ...site.owned,
    ...names,
    "index.html",
  ])
  const outcomes = await copyIntoSite(
    env,
    site.prefix,
    jobs,
    "downloads file not found"
  )
  const assets = files.map((file, index) => {
    const name = names[index]!
    return {
      name,
      size: file.head.size,
      uploaded: isoOf(file.head.uploaded),
      sha256: outcomes.get(name)?.sha256 ?? "",
    }
  })
  await writeGenerated(env, site.prefix, [
    {
      rel: "index.html",
      body: renderDownloadsPage({ lang, title, files: assets, notesHtml }),
      contentType: HTML,
    },
  ])
  await commitSite(env, site, "downloads", [...names, "index.html"], { title })
  await recordSiteSource(env.BUCKET, slug, null)
  return {
    slug,
    kind: "downloads",
    copied: names.length,
    bytes,
    sitesHost: sitesHostOf(env),
  }
}

export async function publishBookshelf(
  env: Env,
  slug: string,
  raw: unknown
): Promise<GeneratedPublishResponse> {
  await requireSitesEnabled(env)
  const body = payload(raw, "bad bookshelf")
  const lang = siteLang(body.lang)
  const title = titleOf(body.title, label(lang, "bookshelf"))
  const keys = fileKeys(body.files, "bad bookshelf").filter((key) =>
    isBookName(basename(key))
  )
  enforceCount("bookshelf", keys.length)
  const files = (await sizedFiles(env, keys, "bookshelf file not found")).sort(
    (a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key)
  )
  enforceCount("bookshelf", files.length)
  const bytes = files.reduce((sum, file) => sum + file.head.size, 0)
  enforceBytes("bookshelf", bytes)

  const site = await openSite(env, slug)
  const names = await allocateTopLevel(
    env,
    site,
    files.map((file) => file.name),
    "bad bookshelf"
  )
  // Cover: the v2 grid rendition of the book, else its v1 thumbnail (first page, 144 px).
  const covers = await mapLimit(files, 6, async (file, index) => {
    const rendition = await env.BUCKET.head(
      renditionKey(file.head.etag, "grid")
    )
    if (rendition)
      return {
        from: rendition.key,
        to: `covers/${names[index]}.${renditionExt(rendition)}`,
        size: rendition.size,
      }
    const digest = file.head.customMetadata?.thumbnail
    if (!isValidThumbnailDigest(digest)) return null
    const thumb = await env.BUCKET.head(thumbnailObjectKey(digest))
    return thumb
      ? { from: thumb.key, to: `covers/${names[index]}.png`, size: thumb.size }
      : null
  })
  const jobs: CopyJob[] = files.map((file, index) => ({
    from: file.key,
    to: names[index]!,
    size: file.head.size,
    contentType: siteMimeType(names[index]!),
  }))
  for (const cover of covers)
    if (cover) jobs.push({ ...cover, contentType: siteMimeType(cover.to) })
  await writeEarlySiteManifest(env.BUCKET, site.prefix, "bookshelf", [
    ...site.owned,
    ...jobs.map((job) => job.to),
    "index.html",
  ])
  await copyIntoSite(env, site.prefix, jobs, "bookshelf file not found")
  const books = files.map((file, index) => ({
    name: names[index]!,
    size: file.head.size,
    uploaded: isoOf(file.head.uploaded),
    cover: covers[index] ? encodePath(covers[index]!.to) : null,
  }))
  await writeGenerated(env, site.prefix, [
    {
      rel: "index.html",
      body: renderBookshelfPage({ lang, title, books }),
      contentType: HTML,
    },
  ])
  await commitSite(
    env,
    site,
    "bookshelf",
    [...jobs.map((job) => job.to), "index.html"],
    {
      title,
      cover: covers.find(Boolean)?.to ?? null,
    }
  )
  await recordSiteSource(env.BUCKET, slug, null)
  return {
    slug,
    kind: "bookshelf",
    copied: names.length,
    bytes,
    sitesHost: sitesHostOf(env),
  }
}
