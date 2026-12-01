/**
 * The one publish pipeline every site kind goes through:
 *
 *   open  → read what the previous publish owns (manifests + an unfinished plan)
 *   early → write the manifest up front (the site is served as generated from now on)
 *   copy  → stream sources into sites/{slug}/ (bounded concurrency, optional SHA-256 on the fly)
 *   write → generated pages (index.html through the trash safety net, feeds…)
 *   commit→ final manifest, delete stale owned files and the other manifest, drop the plan
 *
 * Single-request kinds (album, podcast, downloads, bookshelf, nav) run every step in one call; the
 * batched kinds (dir, docs) persist a plan and run copy/put/finish over several requests.
 */
import { R2_KEYS, SITES_PREFIX } from "@shared/constants"
import { mapLimit } from "../../core/concurrency"
import { loadFeatureFlags } from "../../core/flags"
import { HttpError } from "../../core/http"
import { normalizeSitesHost } from "../../core/hosts"
import type { Env } from "../../env"
import { deleteSiteKeys, putGeneratedIndex, staleRels } from "./files"
import {
  invalidateServePolicy,
  loadOwnedSiteRels,
  manifestNameFor,
  type ManifestKind,
  serializeSiteManifest,
  SITE_MANIFEST_NAMES,
  writeEarlySiteManifest,
} from "./manifest"

export function sitePrefix(slug: string): string {
  return `${SITES_PREFIX}${slug}/`
}

export function sitesHostOf(env: Env): string | null {
  return normalizeSitesHost(env.SITES_HOST) || null
}

export async function requireSitesEnabled(env: Env): Promise<void> {
  if (!(await loadFeatureFlags(env.BUCKET)).sites)
    throw new HttpError(404, "feature_disabled", "Not Found")
}

export const fail = (
  status: number,
  message: string,
  code = status === 404 ? "not_found" : "bad_request"
) => new HttpError(status, code, message)

/* ---------------------------------------------------------------------------------------------- */
/* Plans (batched kinds; legacy shape, 24 h lifetime)                                             */

export interface PlanCopyItem {
  from: string
  to: string
  size: number
  uploaded: string
}

export interface SitePublishPlan {
  version: 1
  id: string
  kind: "dir" | "docs"
  slug: string
  createdAt: string
  lang: "zh" | "en"
  title: string
  source: string
  subdirs: number
  items: PlanCopyItem[]
  /** Previous manifest + unfinished plans: finish deletes those not in the new manifest. */
  owned: string[]
  /** to → bytes copied. */
  done: Record<string, number>
  /** docs: page names (incl. index.html). */
  pages?: string[]
  pagesDone?: Record<string, number>
}

export const SITE_PUBLISH_PLAN_TTL_MS = 24 * 60 * 60 * 1000

export function sitePublishPlanKey(slug: string): string {
  return `${R2_KEYS.sitePublish}${slug}.json`
}

export function isPlanExpired(
  plan: { createdAt?: unknown },
  now = Date.now()
): boolean {
  const created =
    typeof plan.createdAt === "string" ? Date.parse(plan.createdAt) : NaN
  return !Number.isFinite(created) || now - created > SITE_PUBLISH_PLAN_TTL_MS
}

export async function loadPlan(
  bucket: R2Bucket,
  slug: string
): Promise<SitePublishPlan | null> {
  const object = await bucket.get(sitePublishPlanKey(slug))
  if (!object) return null
  try {
    const plan = (await object.json()) as SitePublishPlan
    return plan && plan.version === 1 && Array.isArray(plan.items) ? plan : null
  } catch {
    return null
  }
}

export async function savePlan(
  bucket: R2Bucket,
  plan: SitePublishPlan
): Promise<void> {
  await bucket.put(sitePublishPlanKey(plan.slug), JSON.stringify(plan), {
    httpMetadata: { contentType: "application/json" },
  })
}

export async function hasLivePlan(
  bucket: R2Bucket,
  slug: string
): Promise<boolean> {
  const plan = await loadPlan(bucket, slug)
  return Boolean(plan && !isPlanExpired(plan))
}

export function planTargets(plan: SitePublishPlan | null): string[] {
  return plan
    ? [...plan.items.map((item) => item.to), ...(plan.pages ?? [])]
    : []
}

/* ---------------------------------------------------------------------------------------------- */
/* Pipeline steps                                                                                 */

export interface OpenSite {
  slug: string
  prefix: string
  /** Rels the previous publish owns (manifests' entries, manifest files, an unfinished plan's targets). */
  owned: Set<string>
  /** Only the manifests' view of `owned` (without plan targets). */
  manifestOwned: string[]
}

export async function openSite(env: Env, slug: string): Promise<OpenSite> {
  const prefix = sitePrefix(slug)
  const manifestOwned = await loadOwnedSiteRels(env.BUCKET, prefix)
  const owned = new Set(manifestOwned)
  for (const rel of planTargets(await loadPlan(env.BUCKET, slug)))
    owned.add(rel)
  return { slug, prefix, owned, manifestOwned }
}

export interface CopyJob {
  from: string
  /** Site-relative target. */
  to: string
  size: number
  /** Served type is decided by extension anyway; this keeps R2 metadata honest. */
  contentType?: string
  /** Compute SHA-256 while streaming (downloads). */
  hash?: boolean
}

export interface CopyOutcome {
  to: string
  size: number
  etag: string
  sha256?: string
}

async function digestHex(stream: ReadableStream<Uint8Array>): Promise<string> {
  const digest = new crypto.DigestStream("SHA-256")
  await stream.pipeTo(digest)
  return [...new Uint8Array(await digest.digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
}

/** Stream one object into the site. Copies carry no customMetadata (no thumbnail refs, no locks). */
async function copyOne(
  env: Env,
  prefix: string,
  job: CopyJob,
  missing: string
): Promise<CopyOutcome> {
  const source = await env.BUCKET.get(job.from)
  if (!source) throw fail(404, missing)
  const httpMetadata = {
    contentType:
      job.contentType ??
      source.httpMetadata?.contentType ??
      "application/octet-stream",
  }
  if (!job.hash) {
    const object = await env.BUCKET.put(`${prefix}${job.to}`, source.body, {
      httpMetadata,
    })
    return { to: job.to, size: source.size, etag: object.etag }
  }
  const [forPut, forHash] = source.body.tee()
  const fixed = new FixedLengthStream(source.size)
  const piping = forPut.pipeTo(fixed.writable)
  const [object, sha256] = await Promise.all([
    env.BUCKET.put(`${prefix}${job.to}`, fixed.readable, { httpMetadata }),
    digestHex(forHash),
    piping,
  ])
  return { to: job.to, size: source.size, etag: object.etag, sha256 }
}

export async function copyIntoSite(
  env: Env,
  prefix: string,
  jobs: readonly CopyJob[],
  missingMessage = "source file not found"
): Promise<Map<string, CopyOutcome>> {
  const outcomes = await mapLimit(jobs, 6, (job) =>
    copyOne(env, prefix, job, missingMessage)
  )
  return new Map(outcomes.map((outcome) => [outcome.to, outcome]))
}

export interface GeneratedFile {
  rel: string
  body: string
  contentType: string
}

export async function writeGenerated(
  env: Env,
  prefix: string,
  files: readonly GeneratedFile[]
): Promise<void> {
  for (const file of files) {
    if (file.rel === "index.html")
      await putGeneratedIndex(env, prefix, file.body)
    else
      await env.BUCKET.put(`${prefix}${file.rel}`, file.body, {
        httpMetadata: { contentType: file.contentType },
      })
  }
}

/** Final manifest, stale cleanup, other manifest and plan removal. */
export async function commitSite(
  env: Env,
  site: OpenSite,
  kind: ManifestKind,
  files: readonly string[],
  extra: { title?: string; cover?: string | null } = {}
): Promise<void> {
  const name = manifestNameFor(kind)
  const keep = new Set([...files, name])
  await env.BUCKET.put(
    `${site.prefix}${name}`,
    serializeSiteManifest(kind, [...keep], extra),
    {
      httpMetadata: { contentType: "application/json; charset=utf-8" },
    }
  )
  await env.BUCKET.delete(
    SITE_MANIFEST_NAMES.filter((other) => other !== name).map(
      (other) => `${site.prefix}${other}`
    )
  )
  await deleteSiteKeys(
    env,
    site.prefix,
    staleRels(site.owned, keep).map((rel) => `${site.prefix}${rel}`)
  )
  await env.BUCKET.delete(sitePublishPlanKey(site.slug))
  invalidateServePolicy(site.prefix)
}

export { writeEarlySiteManifest }

/** Head every key with bounded concurrency; 404 with `missing` when one is gone. */
export async function headAll(
  env: Env,
  keys: readonly string[],
  missing: string
): Promise<R2Object[]> {
  return mapLimit(keys, 6, async (key) => {
    const head = await env.BUCKET.head(key)
    if (!head) throw fail(404, missing)
    return head
  })
}
