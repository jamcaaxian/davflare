/**
 * Batched publishes (legacy/functions/sitePublish.ts wire protocol, unchanged):
 *
 *   dir  { phase: "plan", source, lang?, title? } → copy { planId, files[≤60] } × N → finish { planId }
 *   docs { phase: "plan", pages, images, sources, lang?, title? } → put { planId, pages:[{name, html}] }
 *        → copy { planId, files } → finish { planId }
 *
 * The plan is the server's own list (sources validated at plan time and again per batch); the
 * early manifest is written before anything is copied. Docs HTML is rendered by the client
 * (shared/sites/docs.ts) — publishing requires the same rights as uploading a static site.
 */
import type {
  DirPlanResponse,
  DocsPlanResponse,
  DocsPutResponse,
  BatchCopyResponse,
  PublishFinishResponse,
} from "@shared/api/sites"
import { SITES_PREFIX } from "@shared/constants"
import { isInternalKey, normalizeKey } from "@shared/paths"
import { label } from "@shared/sites/labels"
import {
  DOCS_ASSET_DIR,
  isMarkdownName,
  isRasterName,
  SITE_DOCS_PAGE_MAX_BYTES,
  SITE_LIMITS,
  SITE_PUBLISH_BATCH_MAX,
  siteLang,
  siteMimeType,
} from "@shared/sites/rules"
import { mapLimit } from "../../core/concurrency"
import { expectKey } from "../../core/http"
import { isDirectoryMarker } from "../../core/storage"
import type { Env } from "../../env"
import { renderDirPage } from "../../pages/sites/pages"
import { recordSiteSource } from "./config"
import { allocateSiteNames, blockedNames, putGeneratedIndex } from "./files"
import {
  parseSiteManifest,
  SITE_MANIFEST_NAME,
  writeEarlySiteManifest,
} from "./manifest"
import {
  commitSite,
  fail,
  isPlanExpired,
  loadPlan,
  openSite,
  type PlanCopyItem,
  planTargets,
  requireSitesEnabled,
  savePlan,
  sitePrefix,
  sitesHostOf,
  type SitePublishPlan,
} from "./publish-core"

function newPlanId(): string {
  return crypto.randomUUID().replaceAll("-", "")
}

/** `key` is a direct, non-internal child of `source`. */
export function isDirectChildKey(source: string, key: string): boolean {
  if (!source || !key.startsWith(`${source}/`)) return false
  const rest = key.slice(source.length + 1)
  if (
    !rest ||
    rest === "." ||
    rest === ".." ||
    rest.includes("/") ||
    rest.includes("\\") ||
    // eslint-disable-next-line no-control-regex -- control characters are never valid here
    /[\u0000-\u001f]/.test(rest)
  )
    return false
  return !isInternalKey(key)
}

/** A plain drive file key (no decoding, no traversal, not internal). */
export function isPlainFileKey(key: string): boolean {
  if (
    !key ||
    key.length > 1024 ||
    key.startsWith("/") ||
    key.endsWith("/") ||
    key.includes("\\")
  )
    return false
  // eslint-disable-next-line no-control-regex -- control characters are never valid here
  if (/[\u0000-\u001f]/.test(key)) return false
  if (key.split("/").some((part) => !part || part === "." || part === ".."))
    return false
  return !isInternalKey(key)
}

/** Docs scope: the notes' common folder; images must come from its subtree (root ⇒ root level only). */
export function docsScopeOf(keys: readonly string[]): string {
  let common: string[] | null = null
  for (const key of keys) {
    const parts = key.split("/").filter(Boolean)
    parts.pop()
    if (common === null) {
      common = parts
      continue
    }
    let i = 0
    while (i < common.length && i < parts.length && common[i] === parts[i])
      i += 1
    common = common.slice(0, i)
  }
  return (common ?? []).join("/")
}

export function isInDocsScope(key: string, scope: string): boolean {
  if (!isPlainFileKey(key)) return false
  return scope ? key.startsWith(`${scope}/`) : !key.includes("/")
}

function isDocsPageName(name: string): boolean {
  return (
    !name.includes("/") &&
    /\.html$/i.test(name) &&
    // eslint-disable-next-line no-control-regex -- control characters are never valid here
    !/[\u0000-\u001f]/.test(name)
  )
}

async function planForBatch(
  env: Env,
  slug: string,
  planId: unknown,
  kind: SitePublishPlan["kind"]
): Promise<SitePublishPlan> {
  if (typeof planId !== "string" || !planId) throw fail(400, "bad planId")
  const plan = await loadPlan(env.BUCKET, slug)
  if (!plan) throw fail(409, "publish plan not found", "conflict")
  if (plan.id !== planId)
    throw fail(409, "publish superseded by a newer publish", "conflict")
  if (isPlanExpired(plan))
    throw fail(409, "publish plan expired, please publish again", "conflict")
  if ((plan.kind ?? "dir") !== kind)
    throw fail(409, "publish plan kind mismatch", "conflict")
  return plan
}

/** A pre-existing index.html the manifest never owned stays out of the early manifest (#169). */
async function earlyIndexRels(
  env: Env,
  prefix: string,
  manifestOwned: readonly string[]
): Promise<string[]> {
  if (manifestOwned.includes("index.html")) return ["index.html"]
  return (await env.BUCKET.head(`${prefix}index.html`)) ? [] : ["index.html"]
}

function bytesLimit(plan: SitePublishPlan): number {
  return plan.kind === "docs" ? SITE_LIMITS.docs.bytes : SITE_LIMITS.dir.bytes
}

function bytesDone(plan: SitePublishPlan): number {
  const copied = Object.values(plan.done).reduce((sum, size) => sum + size, 0)
  return (
    copied +
    Object.values(plan.pagesDone ?? {}).reduce((sum, size) => sum + size, 0)
  )
}

function progress(plan: SitePublishPlan) {
  return {
    done:
      Object.keys(plan.done).length + Object.keys(plan.pagesDone ?? {}).length,
    total: plan.items.length + (plan.pages?.length ?? 0),
  }
}

/* ---------------------------------------------------------------------------------------------- */
/* dir                                                                                            */

async function planDir(
  env: Env,
  slug: string,
  body: Record<string, unknown>
): Promise<DirPlanResponse> {
  const source = expectKey(
    normalizeKey(typeof body.source === "string" ? body.source : null)
  )
  const target = `${SITES_PREFIX}${slug}`
  if (source === target || source.startsWith(`${target}/`))
    throw fail(400, "source cannot be the target site folder")

  const files: { key: string; name: string; size: number; uploaded: string }[] =
    []
  const subdirs = new Set<string>()
  let cursor: string | undefined
  let sawAnything = false
  for (;;) {
    const listing = await env.BUCKET.list({
      prefix: `${source}/`,
      delimiter: "/",
      cursor,
      include: ["httpMetadata", "customMetadata"],
    })
    for (const prefix of listing.delimitedPrefixes) {
      sawAnything = true
      if (!isInternalKey(prefix.replace(/\/$/, "")))
        subdirs.add(prefix.replace(/\/$/, ""))
    }
    for (const object of listing.objects) {
      sawAnything = true
      if (isDirectoryMarker(object)) {
        subdirs.add(object.key)
        continue
      }
      if (!isDirectChildKey(source, object.key)) continue
      files.push({
        key: object.key,
        name: object.key.slice(source.length + 1),
        size: object.size,
        uploaded: object.uploaded.toISOString(),
      })
      if (files.length > SITE_LIMITS.dir.files)
        throw fail(400, `file limit exceeded: >${SITE_LIMITS.dir.files}`)
    }
    if (!listing.truncated) break
    cursor = listing.cursor
  }
  if (!sawAnything) {
    const marker = await env.BUCKET.head(source)
    if (!marker || !isDirectoryMarker(marker))
      throw fail(404, "source folder not found")
  }
  const bytes = files.reduce((sum, file) => sum + file.size, 0)
  if (files.length === 0) throw fail(400, "no files")
  if (bytes > SITE_LIMITS.dir.bytes)
    throw fail(400, `size limit exceeded: ${bytes} > ${SITE_LIMITS.dir.bytes}`)
  files.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }))

  const site = await openSite(env, slug)
  const names = allocateSiteNames(
    files.map((file) => file.name),
    await blockedNames(env.BUCKET, site.prefix, site.owned)
  )
  if (!names) throw fail(400, "cannot allocate file names")
  const lang = siteLang(body.lang)
  const titleRaw = typeof body.title === "string" ? body.title.trim() : ""
  const plan: SitePublishPlan = {
    version: 1,
    id: newPlanId(),
    kind: "dir",
    slug,
    createdAt: new Date().toISOString(),
    lang,
    title: (titleRaw || source.split("/").pop() || label(lang, "dir")).slice(
      0,
      200
    ),
    source,
    subdirs: subdirs.size,
    items: files.map((file, index) => ({
      from: file.key,
      to: names[index]!,
      size: file.size,
      uploaded: file.uploaded,
    })),
    owned: [...site.owned],
    done: {},
  }
  await savePlan(env.BUCKET, plan)
  await writeEarlySiteManifest(env.BUCKET, site.prefix, "dir", [
    ...[...site.owned].filter((rel) => rel !== "index.html"),
    ...planTargets(plan),
    ...(await earlyIndexRels(env, site.prefix, site.manifestOwned)),
  ])
  return {
    slug,
    kind: "dir",
    planId: plan.id,
    total: plan.items.length,
    bytes,
    subdirs: plan.subdirs,
    files: plan.items.map((item) => item.to),
    batchMax: SITE_PUBLISH_BATCH_MAX,
  }
}

/* ---------------------------------------------------------------------------------------------- */
/* copy (dir + docs images)                                                                       */

function copyAllowed(plan: SitePublishPlan, item: PlanCopyItem): boolean {
  if (plan.kind === "docs") {
    const parts = item.to.split("/")
    return (
      parts.length === 2 &&
      parts[0] === DOCS_ASSET_DIR &&
      isPlainFileKey(item.from) &&
      isRasterName(item.from)
    )
  }
  return isDirectChildKey(plan.source, item.from) && !item.to.includes("/")
}

async function copyBatch(
  env: Env,
  slug: string,
  kind: SitePublishPlan["kind"],
  body: Record<string, unknown>
): Promise<BatchCopyResponse> {
  const plan = await planForBatch(env, slug, body.planId, kind)
  if (!Array.isArray(body.files) || body.files.length === 0)
    throw fail(400, "bad files")
  if (body.files.length > SITE_PUBLISH_BATCH_MAX)
    throw fail(
      400,
      `batch too large: ${body.files.length} > ${SITE_PUBLISH_BATCH_MAX}`
    )
  const byTarget = new Map(plan.items.map((item) => [item.to, item]))
  const batch: PlanCopyItem[] = []
  for (const raw of body.files) {
    if (typeof raw !== "string") throw fail(400, "bad files")
    const item = byTarget.get(raw)
    if (!item) throw fail(400, "file not in publish plan")
    if (!copyAllowed(plan, item))
      throw fail(
        400,
        plan.kind === "dir" ? "file outside source folder" : "bad image source"
      )
    batch.push(item)
  }
  const prefix = sitePrefix(slug)
  const limit = bytesLimit(plan)
  let doneBytes = bytesDone(plan)
  await mapLimit(batch, 6, async (item) => {
    const object = await env.BUCKET.get(item.from)
    if (!object || isDirectoryMarker(object)) {
      throw fail(
        409,
        `source file missing: ${plan.kind === "dir" ? item.from.slice(plan.source.length + 1) : item.from}`,
        "conflict"
      )
    }
    const previous = plan.done[item.to] ?? 0
    if (doneBytes - previous + object.size > limit) {
      await object.body.cancel()
      throw fail(400, `size limit exceeded: >${limit}`)
    }
    doneBytes = doneBytes - previous + object.size
    // Docs images are forced to an image type so nothing on the sites host renders as a page.
    const httpMetadata =
      plan.kind === "docs"
        ? { contentType: siteMimeType(item.from) }
        : object.httpMetadata
    await env.BUCKET.put(`${prefix}${item.to}`, object.body, { httpMetadata })
    plan.done[item.to] = object.size
  })
  await savePlan(env.BUCKET, plan)
  return { slug, copied: batch.length, ...progress(plan) }
}

/* ---------------------------------------------------------------------------------------------- */
/* docs                                                                                           */

async function planDocs(
  env: Env,
  slug: string,
  body: Record<string, unknown>
): Promise<DocsPlanResponse> {
  if (
    !Array.isArray(body.pages) ||
    !body.pages.every((name) => typeof name === "string")
  )
    throw fail(400, "bad pages")
  const images = body.images === undefined ? [] : body.images
  if (!Array.isArray(images) || !images.every((key) => typeof key === "string"))
    throw fail(400, "bad images")
  const pageNames = body.pages as string[]
  const imageKeys = images as string[]
  const sources = body.sources
  if (
    !Array.isArray(sources) ||
    sources.length !== pageNames.length ||
    !sources.every(
      (key) =>
        typeof key === "string" && isPlainFileKey(key) && isMarkdownName(key)
    )
  ) {
    throw fail(400, "bad sources")
  }
  const sourceKeys = sources as string[]
  if (pageNames.length + imageKeys.length > SITE_LIMITS.docs.files) {
    throw fail(
      400,
      `file limit exceeded: ${pageNames.length + imageKeys.length} > ${SITE_LIMITS.docs.files}`
    )
  }
  if (new Set(sourceKeys).size !== sourceKeys.length)
    throw fail(400, "duplicate sources")
  // The scope comes from the notes, so they must really exist (#158).
  await mapLimit(sourceKeys, 6, async (key) => {
    const object = await env.BUCKET.head(key)
    if (!object || isDirectoryMarker(object))
      throw fail(409, `source missing: ${key.split("/").pop()}`, "conflict")
  })
  const scope = docsScopeOf(sourceKeys)
  if (new Set(imageKeys).size !== imageKeys.length)
    throw fail(400, "duplicate images")
  const targetPrefix = sitePrefix(slug)
  const imageItems = await mapLimit(imageKeys, 6, async (key) => {
    if (
      !isPlainFileKey(key) ||
      !isRasterName(key) ||
      key.startsWith(targetPrefix)
    )
      throw fail(400, "bad image source")
    if (!isInDocsScope(key, scope))
      throw fail(
        400,
        `image outside the published folder: ${key.split("/").pop()}`
      )
    const object = await env.BUCKET.head(key)
    if (!object || isDirectoryMarker(object))
      throw fail(409, `image missing: ${key.split("/").pop()}`, "conflict")
    return { key, size: object.size, uploaded: object.uploaded.toISOString() }
  })
  const imageBytes = imageItems.reduce((sum, item) => sum + item.size, 0)
  if (pageNames.length === 0) throw fail(400, "no files")
  if (imageBytes > SITE_LIMITS.docs.bytes)
    throw fail(
      400,
      `size limit exceeded: ${imageBytes} > ${SITE_LIMITS.docs.bytes}`
    )

  const site = await openSite(env, slug)
  const pages = allocateSiteNames(
    pageNames,
    await blockedNames(env.BUCKET, site.prefix, site.owned)
  )
  const assets = allocateSiteNames(
    imageItems.map((item) => item.key.split("/").pop() || "image"),
    await blockedNames(env.BUCKET, site.prefix, site.owned, DOCS_ASSET_DIR)
  )
  if (!pages || !assets || pages.some((name) => !isDocsPageName(name)))
    throw fail(400, "cannot allocate file names")

  const lang = siteLang(body.lang)
  const titleRaw = typeof body.title === "string" ? body.title.trim() : ""
  const plan: SitePublishPlan = {
    version: 1,
    id: newPlanId(),
    kind: "docs",
    slug,
    createdAt: new Date().toISOString(),
    lang,
    title: (titleRaw || label(lang, "docs")).slice(0, 200),
    source: "",
    subdirs: 0,
    items: imageItems.map((item, index) => ({
      from: item.key,
      to: `${DOCS_ASSET_DIR}/${assets[index]}`,
      size: item.size,
      uploaded: item.uploaded,
    })),
    pages: [...pages, "index.html"],
    pagesDone: {},
    owned: [...site.owned],
    done: {},
  }
  await savePlan(env.BUCKET, plan)
  const earlyIndex = await earlyIndexRels(env, site.prefix, site.manifestOwned)
  await writeEarlySiteManifest(env.BUCKET, site.prefix, "docs", [
    ...[...site.owned].filter((rel) => rel !== "index.html"),
    ...planTargets(plan).filter((rel) => rel !== "index.html"),
    ...earlyIndex,
  ])
  return {
    slug,
    kind: "docs",
    planId: plan.id,
    pages,
    images: plan.items.map((item) => item.to),
    total: plan.items.length + plan.pages!.length,
    bytes: imageBytes,
    batchMax: SITE_PUBLISH_BATCH_MAX,
    pageMaxBytes: SITE_DOCS_PAGE_MAX_BYTES,
  }
}

async function putDocs(
  env: Env,
  slug: string,
  body: Record<string, unknown>
): Promise<DocsPutResponse> {
  const plan = await planForBatch(env, slug, body.planId, "docs")
  if (!Array.isArray(body.pages) || body.pages.length === 0)
    throw fail(400, "bad pages")
  if (body.pages.length > SITE_PUBLISH_BATCH_MAX)
    throw fail(
      400,
      `batch too large: ${body.pages.length} > ${SITE_PUBLISH_BATCH_MAX}`
    )
  const allowed = new Set(plan.pages ?? [])
  const encoder = new TextEncoder()
  const batch: { name: string; html: string; bytes: number }[] = []
  for (const raw of body.pages) {
    if (!raw || typeof raw !== "object") throw fail(400, "bad pages")
    const { name, html } = raw as { name?: unknown; html?: unknown }
    if (typeof name !== "string" || typeof html !== "string")
      throw fail(400, "bad pages")
    if (!allowed.has(name) || !isDocsPageName(name))
      throw fail(400, "page not in publish plan")
    const bytes = encoder.encode(html).length
    if (bytes > SITE_DOCS_PAGE_MAX_BYTES)
      throw fail(400, `page too large: ${name}`)
    batch.push({ name, html, bytes })
  }
  const pagesDone = plan.pagesDone ?? {}
  let doneBytes = bytesDone(plan)
  for (const page of batch) {
    doneBytes = doneBytes - (pagesDone[page.name] ?? 0) + page.bytes
    pagesDone[page.name] = page.bytes
  }
  if (doneBytes > SITE_LIMITS.docs.bytes)
    throw fail(400, `size limit exceeded: >${SITE_LIMITS.docs.bytes}`)
  const prefix = sitePrefix(slug)
  for (const page of batch) {
    if (page.name === "index.html") {
      await putGeneratedIndex(env, prefix, page.html)
      // Record the generated index in the early manifest so an abandoned publish cleans it up.
      const existing = await env.BUCKET.get(`${prefix}${SITE_MANIFEST_NAME}`)
      const files = existing
        ? parseSiteManifest(await existing.text()).files
        : []
      if (!files.includes("index.html"))
        await writeEarlySiteManifest(env.BUCKET, prefix, "docs", [
          ...files,
          "index.html",
        ])
      continue
    }
    await env.BUCKET.put(`${prefix}${page.name}`, page.html, {
      httpMetadata: { contentType: "text/html; charset=utf-8" },
    })
  }
  plan.pagesDone = pagesDone
  await savePlan(env.BUCKET, plan)
  return { slug, written: batch.length, ...progress(plan) }
}

/* ---------------------------------------------------------------------------------------------- */
/* finish                                                                                         */

async function finish(
  env: Env,
  slug: string,
  kind: SitePublishPlan["kind"],
  body: Record<string, unknown>
): Promise<PublishFinishResponse> {
  const plan = await planForBatch(env, slug, body.planId, kind)
  const missing = plan.items.filter((item) => plan.done[item.to] === undefined)
  if (missing.length > 0)
    throw fail(409, `files not copied yet: ${missing.length}`, "conflict")
  const pages = plan.pages ?? []
  const missingPages = pages.filter(
    (name) => plan.pagesDone?.[name] === undefined
  )
  if (missingPages.length > 0)
    throw fail(
      409,
      `pages not uploaded yet: ${missingPages.length}`,
      "conflict"
    )

  const site = {
    slug,
    prefix: sitePrefix(slug),
    owned: new Set(plan.owned),
    manifestOwned: plan.owned,
  }
  if (plan.kind === "dir") {
    const html = renderDirPage({
      lang: plan.lang,
      title: plan.title,
      subdirs: plan.subdirs,
      files: plan.items.map((item) => ({
        name: item.to,
        size: plan.done[item.to] ?? item.size,
        uploaded: item.uploaded,
      })),
    })
    await putGeneratedIndex(env, site.prefix, html)
    await commitSite(
      env,
      site,
      "dir",
      [...plan.items.map((item) => item.to), "index.html"],
      { title: plan.title }
    )
  } else {
    await commitSite(
      env,
      site,
      "docs",
      [...pages, ...plan.items.map((item) => item.to)],
      { title: plan.title }
    )
  }
  await recordSiteSource(
    env.BUCKET,
    slug,
    plan.kind === "dir" ? plan.source : null
  )
  return {
    slug,
    kind: plan.kind,
    copied:
      plan.kind === "dir"
        ? plan.items.length
        : pages.length - 1 + plan.items.length,
    bytes: bytesDone(plan),
    sitesHost: sitesHostOf(env),
  }
}

/* ---------------------------------------------------------------------------------------------- */

function phaseBody(raw: unknown, bad: string): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw fail(400, bad)
  return raw as Record<string, unknown>
}

export async function handleDirPublish(env: Env, slug: string, raw: unknown) {
  await requireSitesEnabled(env)
  const body = phaseBody(raw, "bad dir")
  if (body.phase === "plan") return planDir(env, slug, body)
  if (body.phase === "copy") return copyBatch(env, slug, "dir", body)
  if (body.phase === "finish") return finish(env, slug, "dir", body)
  throw fail(400, "bad phase")
}

export async function handleDocsPublish(env: Env, slug: string, raw: unknown) {
  await requireSitesEnabled(env)
  const body = phaseBody(raw, "bad docs")
  if (body.phase === "plan") return planDocs(env, slug, body)
  if (body.phase === "put") return putDocs(env, slug, body)
  if (body.phase === "copy") return copyBatch(env, slug, "docs", body)
  if (body.phase === "finish") return finish(env, slug, "docs", body)
  throw fail(400, "bad phase")
}
