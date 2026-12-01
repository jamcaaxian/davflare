/**
 * Per-site configuration `_$flaredrive$/sites/{slug}.json` (legacy format, extra fields optional).
 * Reads are isolate-cached for 10 s and refreshed on every write in the same isolate; other
 * isolates may serve a previous config for up to that long (password changes included).
 */
import { R2_KEYS } from "@shared/constants"
import type { SiteStats } from "@shared/api/sites"
import { TtlCache } from "../../core/cache"

export interface SiteConfig {
  slug: string
  spa?: boolean
  /** Legacy: unsalted SHA-256 hex. v2: `pbkdf2-sha256$<iterations>$<salt>$<hash>`. Never returned. */
  passwordHash?: string
  hostname?: string
  /** Folder the site was last published from (folder publish / public directory). */
  source?: string
  stats?: SiteStats
  /** When the serving rules last changed (generated → plain); merged into Last-Modified. */
  policyAt?: string
  /** v2: random id in edge-cache keys; rotated when access rules change so cached copies die. */
  cacheEpoch?: string
}

export function siteConfigKey(slug: string): string {
  return `${R2_KEYS.siteConfigs}${slug}.json`
}

const configCache = new TtlCache<string, SiteConfig | null>(10_000, 500)

async function readConfig(
  bucket: R2Bucket,
  slug: string
): Promise<SiteConfig | null> {
  const object = await bucket.get(siteConfigKey(slug))
  if (object === null) return null
  try {
    const config = (await object.json()) as SiteConfig | null
    return config && typeof config === "object" ? { ...config, slug } : null
  } catch {
    return null
  }
}

export function loadSiteConfig(
  bucket: R2Bucket,
  slug: string,
  options: { fresh?: boolean } = {}
): Promise<SiteConfig | null> {
  if (options.fresh) {
    return readConfig(bucket, slug).then((config) => {
      configCache.set(slug, config)
      return config
    })
  }
  return configCache.getOrLoad(slug, () => readConfig(bucket, slug))
}

export async function saveSiteConfig(
  bucket: R2Bucket,
  config: SiteConfig
): Promise<void> {
  await bucket.put(siteConfigKey(config.slug), JSON.stringify(config), {
    httpMetadata: { contentType: "application/json" },
  })
  configCache.set(config.slug, { ...config })
}

export async function deleteSiteConfig(
  bucket: R2Bucket,
  slug: string
): Promise<void> {
  await bucket.delete(siteConfigKey(slug))
  configCache.set(slug, null)
}

export function newCacheEpoch(): string {
  return crypto.randomUUID().replaceAll("-", "").slice(0, 12)
}

/** Versioned assets are edge-cached only for sites with an epoch (rotated on delete/password change). */
export async function ensureCacheEpoch(
  bucket: R2Bucket,
  slug: string
): Promise<void> {
  const config = await loadSiteConfig(bucket, slug, { fresh: true })
  if (config?.cacheEpoch) return
  await saveSiteConfig(bucket, {
    ...(config ?? { slug }),
    slug,
    cacheEpoch: newCacheEpoch(),
  })
}

export function siteConfigPolicyAt(
  config: SiteConfig | null | undefined
): Date | null {
  if (!config?.policyAt) return null
  const time = Date.parse(config.policyAt)
  return Number.isFinite(time) ? new Date(time) : null
}

/**
 * Remember where a site was published from (`null` clears it) and optionally when its serving
 * rules changed. No config is created just to record "no source".
 */
export async function recordSiteSource(
  bucket: R2Bucket,
  slug: string,
  source: string | null,
  options: { policyAt?: Date } = {}
): Promise<void> {
  const existing = await loadSiteConfig(bucket, slug, { fresh: true })
  if (!existing && !source && !options.policyAt) return
  const config: SiteConfig = { ...(existing ?? {}), slug }
  if ((config.source ?? null) === source && !options.policyAt) return
  if (source) config.source = source
  else delete config.source
  if (options.policyAt) config.policyAt = options.policyAt.toISOString()
  await saveSiteConfig(bucket, config)
}
