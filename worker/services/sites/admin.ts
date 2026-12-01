/**
 * Site management: list (+ stats), slug pre-flight, configuration, delete.
 * Legacy contract: legacy/functions/api/sites.ts (GET/POST config/DELETE).
 */
import type {
  DeleteSiteResponse,
  SiteCheckResponse,
  SiteConfigResponse,
  SitesListResponse,
  SiteStats,
  SiteSummary,
} from "@shared/api/sites"
import { SITES_PREFIX } from "@shared/constants"
import { SITE_PASSWORD_MAX_LEN } from "@shared/sites/rules"
import { mapLimit } from "../../core/concurrency"
import {
  invalidateCustomSiteSlug,
  isValidHostname,
  lookupCustomSiteSlug,
  normalizeHostname,
  normalizeSitesHost,
  siteHostnameKey,
} from "../../core/hosts"
import { HttpError } from "../../core/http"
import type { Env } from "../../env"
import {
  deleteSiteConfig,
  loadSiteConfig,
  newCacheEpoch,
  saveSiteConfig,
  type SiteConfig,
} from "./config"
import {
  invalidateServePolicy,
  loadServePolicy,
  SITE_MANIFEST_NAMES,
  siteKindOf,
} from "./manifest"
import { hashSitePassword } from "./password"
import {
  fail,
  hasLivePlan,
  sitePrefix,
  sitePublishPlanKey,
  sitesHostOf,
} from "./publish-core"

const STATS_MAX_OBJECTS = 5000
const STATS_TTL_MS = 10 * 60 * 1000
const DELETE_MAX_OBJECTS = 5000

async function listSlugs(bucket: R2Bucket): Promise<string[]> {
  const slugs: string[] = []
  let cursor: string | undefined
  do {
    const listing = await bucket.list({
      prefix: SITES_PREFIX,
      delimiter: "/",
      cursor,
    })
    for (const prefix of listing.delimitedPrefixes) {
      const slug = prefix.slice(SITES_PREFIX.length).replace(/\/$/, "")
      if (slug) slugs.push(slug)
    }
    cursor = listing.truncated ? listing.cursor : undefined
  } while (cursor)
  return slugs
}

/** A site folder that only holds manifests from an abandoned plan is not a site (#160). */
async function isAbandonedPlaceholder(
  bucket: R2Bucket,
  slug: string
): Promise<boolean> {
  const prefix = sitePrefix(slug)
  const listing = await bucket.list({
    prefix,
    limit: SITE_MANIFEST_NAMES.length + 1,
  })
  if (listing.objects.length === 0 || listing.truncated) return false
  const onlyManifests = listing.objects.every((object) =>
    (SITE_MANIFEST_NAMES as readonly string[]).includes(
      object.key.slice(prefix.length)
    )
  )
  return onlyManifests && !(await hasLivePlan(bucket, slug))
}

async function computeStats(
  bucket: R2Bucket,
  slug: string,
  cached: SiteStats | undefined
): Promise<SiteStats> {
  if (cached && Date.now() - new Date(cached.cachedAt).getTime() < STATS_TTL_MS)
    return cached
  let objects = 0
  let size = 0
  let truncated = false
  let cursor: string | undefined
  do {
    const listing = await bucket.list({
      prefix: sitePrefix(slug),
      cursor,
      limit: 1000,
    })
    for (const object of listing.objects) {
      objects += 1
      size += object.size
      if (objects >= STATS_MAX_OBJECTS) {
        truncated = listing.truncated
        break
      }
    }
    if (truncated || objects >= STATS_MAX_OBJECTS || !listing.truncated) break
    cursor = listing.cursor
  } while (cursor)
  return {
    objects,
    size,
    cachedAt: new Date().toISOString(),
    ...(truncated ? { truncated: true } : {}),
  }
}

export async function listSites(
  env: Env,
  options: { stats?: boolean; statsSlug?: string | null } = {}
): Promise<SitesListResponse> {
  const slugs = await listSlugs(env.BUCKET)
  const sites = await mapLimit(
    slugs,
    6,
    async (slug): Promise<SiteSummary | null> => {
      if (await isAbandonedPlaceholder(env.BUCKET, slug)) return null
      const [stored, policy] = await Promise.all([
        loadSiteConfig(env.BUCKET, slug),
        loadServePolicy(env.BUCKET, sitePrefix(slug)),
      ])
      const config: SiteConfig = stored ?? { slug }
      let stats = config.stats
      if (options.stats && (!options.statsSlug || options.statsSlug === slug)) {
        stats = await computeStats(env.BUCKET, slug, config.stats)
        if (stats !== config.stats)
          await saveSiteConfig(env.BUCKET, { ...config, slug, stats })
      }
      return {
        slug,
        spa: Boolean(config.spa),
        passwordProtected: Boolean(config.passwordHash),
        hostname: config.hostname ?? null,
        stats: stats ?? null,
        kind: siteKindOf(policy),
        source: config.source ?? null,
        title: policy.title ?? null,
        cover: policy.cover ?? null,
        updatedAt: policy.updatedAt?.toISOString() ?? null,
      }
    }
  )
  return {
    sitesHost: sitesHostOf(env),
    sites: sites.filter((site): site is SiteSummary => site !== null),
  }
}

export async function checkSiteSlug(
  env: Env,
  slug: string
): Promise<SiteCheckResponse> {
  const [listing, config, policy] = await Promise.all([
    env.BUCKET.list({ prefix: sitePrefix(slug), limit: 1 }),
    loadSiteConfig(env.BUCKET, slug, { fresh: true }),
    loadServePolicy(env.BUCKET, sitePrefix(slug)),
  ])
  const exists =
    listing.objects.length > 0 &&
    !(await isAbandonedPlaceholder(env.BUCKET, slug))
  return {
    slug,
    exists,
    kind: exists ? siteKindOf(policy) : null,
    source: exists ? (config?.source ?? null) : null,
  }
}

export interface ConfigureInput {
  spa?: boolean
  /** string = set, null/"" = clear, undefined = keep. */
  password?: string | null
  hostname?: string | null
}

/** Update a site's settings. `driveHost` is the request Host: a custom domain may never shadow it. */
export async function configureSite(
  env: Env,
  slug: string,
  input: ConfigureInput,
  driveHost: string
): Promise<SiteConfigResponse> {
  const existing = await env.BUCKET.list({ prefix: sitePrefix(slug), limit: 1 })
  if (existing.objects.length === 0) throw fail(404, "Site not found")
  const config: SiteConfig = {
    ...((await loadSiteConfig(env.BUCKET, slug, { fresh: true })) ?? { slug }),
    slug,
  }
  if (typeof input.spa === "boolean") config.spa = input.spa

  if (input.password !== undefined) {
    if (input.password === null || input.password === "") {
      delete config.passwordHash
    } else if (input.password.length > SITE_PASSWORD_MAX_LEN) {
      throw fail(400, "Password too long")
    } else {
      config.passwordHash = await hashSitePassword(input.password)
    }
    // Edge-cached copies of a formerly public site must not outlive the change.
    config.cacheEpoch = newCacheEpoch()
  }

  if (input.hostname !== undefined) {
    if (input.hostname === null || input.hostname === "") {
      if (config.hostname) {
        await env.BUCKET.delete(siteHostnameKey(config.hostname))
        invalidateCustomSiteSlug(config.hostname)
        delete config.hostname
      }
    } else {
      const hostname = normalizeHostname(input.hostname)
      if (!isValidHostname(hostname)) throw fail(400, "Bad hostname")
      const sitesHost = normalizeSitesHost(env.SITES_HOST)
      if (sitesHost && hostname === sitesHost)
        throw fail(400, "Hostname cannot equal SITES_HOST")
      if (hostname === normalizeHostname(driveHost))
        throw fail(400, "Hostname cannot be the drive's own domain")
      const owner = await lookupCustomSiteSlug(env.BUCKET, hostname)
      if (owner && owner !== slug)
        throw new HttpError(409, "conflict", "Hostname already in use")
      if (config.hostname && config.hostname !== hostname) {
        await env.BUCKET.delete(siteHostnameKey(config.hostname))
        invalidateCustomSiteSlug(config.hostname)
      }
      await env.BUCKET.put(siteHostnameKey(hostname), slug, {
        httpMetadata: { contentType: "text/plain; charset=utf-8" },
      })
      invalidateCustomSiteSlug(hostname)
      config.hostname = hostname
    }
  }

  await saveSiteConfig(env.BUCKET, config)
  return {
    slug,
    spa: Boolean(config.spa),
    passwordProtected: Boolean(config.passwordHash),
    hostname: config.hostname ?? null,
  }
}

/**
 * Delete a site's files (counted first: over the cap nothing is deleted). Keeps the config so a
 * redeploy keeps its settings, unless `purge` (config and custom domain go too).
 */
export async function deleteSite(
  env: Env,
  slug: string,
  options: { purge?: boolean } = {}
): Promise<DeleteSiteResponse> {
  const keys: string[] = []
  let cursor: string | undefined
  do {
    const listing = await env.BUCKET.list({ prefix: sitePrefix(slug), cursor })
    for (const object of listing.objects) keys.push(object.key)
    if (keys.length > DELETE_MAX_OBJECTS)
      throw fail(
        400,
        `站点对象超过 ${DELETE_MAX_OBJECTS}，请用 WebDAV/CLI 分批清理`
      )
    cursor = listing.truncated ? listing.cursor : undefined
  } while (cursor)
  for (let start = 0; start < keys.length; start += 1000)
    await env.BUCKET.delete(keys.slice(start, start + 1000))
  await env.BUCKET.delete(sitePublishPlanKey(slug))
  invalidateServePolicy(sitePrefix(slug))
  const config = await loadSiteConfig(env.BUCKET, slug, { fresh: true })
  if (options.purge) {
    if (config?.hostname) {
      await env.BUCKET.delete(siteHostnameKey(config.hostname))
      invalidateCustomSiteSlug(config.hostname)
    }
    await deleteSiteConfig(env.BUCKET, slug)
  } else if (config) {
    const { stats: _stats, ...rest } = config
    await saveSiteConfig(env.BUCKET, { ...rest, cacheEpoch: newCacheEpoch() })
  }
  return { slug, deleted: keys.length }
}
