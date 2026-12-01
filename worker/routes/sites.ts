/**
 * `/api/sites` (shared/api/sites.ts) plus the two hosting entry points worker/index.ts calls:
 * `handleSitesHostRequest` (Host == SITES_HOST) and `handleCustomSiteRequest` (custom domain).
 * Auth: owner or a token with scope "api"; mutations need a writable principal; a token with a
 * root must cover `sites/{slug}` and every source key it names.
 */
import { SITES_PREFIX } from "@shared/constants"
import { isValidSiteSlug } from "@shared/sites/rules"
import type { Context } from "hono"
import {
  assertWithinRoot,
  requireScope,
  requireWritable,
  type Principal,
} from "../core/auth"
import { requestHost } from "../core/hosts"
import { badRequest, json } from "../core/http"
import { isRecord, readJson } from "../core/validate"
import { createRouter, type AppEnv } from "../hono"
import {
  checkSiteSlug,
  configureSite,
  deleteSite,
  handleDirPublish,
  handleDocsPublish,
  listSites,
  prepareStaticSite,
  publishAlbum,
  publishBookshelf,
  publishDownloads,
  publishFolderAsSite,
  publishNav,
  publishPodcast,
} from "../services/sites"

export {
  handleCustomSiteRequest,
  handleSitesHostRequest,
} from "../services/sites"

export const sitesRoutes = createRouter()

const MAX_BODY_BYTES = 24 * 1024 * 1024 // docs `put` batches carry rendered pages

function slugOf(raw: unknown): string {
  const slug = String(raw ?? "")
    .trim()
    .toLowerCase()
  if (!isValidSiteSlug(slug)) throw badRequest("Bad slug", "bad_slug")
  return slug
}

/** Keys a POST names as sources (for rooted tokens). */
function sourceKeys(body: Record<string, unknown>): string[] {
  const keys: string[] = []
  const add = (value: unknown) => {
    if (typeof value === "string" && value.trim())
      keys.push(value.trim().replace(/^\/+|\/+$/g, ""))
  }
  add(body.source)
  for (const field of [
    "album",
    "podcast",
    "downloads",
    "bookshelf",
    "dir",
    "docs",
  ]) {
    const part = body[field]
    if (!isRecord(part)) continue
    add(part.source)
    add(part.readmeKey)
    for (const list of [part.files, part.sources, part.images])
      if (Array.isArray(list)) list.forEach(add)
  }
  return keys
}

function guardWrite(principal: Principal, slug: string): void {
  requireScope(principal, "api")
  requireWritable(principal)
  assertWithinRoot(principal, `${SITES_PREFIX}${slug}`)
}

sitesRoutes.get("/", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  assertWithinRoot(principal, SITES_PREFIX.replace(/\/$/, ""))
  const check = c.req.query("check")
  if (check !== undefined)
    return json(await checkSiteSlug(c.env, slugOf(check)))
  return json(
    await listSites(c.env, {
      stats: c.req.query("stats") === "1",
      statsSlug: c.req.query("slug") ?? null,
    })
  )
})

sitesRoutes.post("/", async (c: Context<AppEnv>) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  const body = await readJson(c.req.raw, MAX_BODY_BYTES)
  if (!isRecord(body)) throw badRequest()
  const slug = slugOf(body.slug)
  guardWrite(principal, slug)
  for (const key of sourceKeys(body)) assertWithinRoot(principal, key)
  const env = c.env
  const has = (field: string) =>
    Object.prototype.hasOwnProperty.call(body, field)

  if (typeof body.source === "string" && body.source.trim()) {
    return json(await publishFolderAsSite(env, { slug, source: body.source }))
  }
  if (has("nav")) return json(await publishNav(env, slug, body.nav))
  if (has("album")) return json(await publishAlbum(env, slug, body.album))
  if (has("podcast")) return json(await publishPodcast(env, slug, body.podcast))
  if (has("downloads"))
    return json(await publishDownloads(env, slug, body.downloads))
  if (has("bookshelf"))
    return json(await publishBookshelf(env, slug, body.bookshelf))
  if (has("dir")) return json(await handleDirPublish(env, slug, body.dir))
  if (has("docs")) return json(await handleDocsPublish(env, slug, body.docs))
  if (body.prepareStatic === true)
    return json(await prepareStaticSite(env, slug))

  if (
    has("password") &&
    body.password !== null &&
    typeof body.password !== "string"
  )
    throw badRequest("Bad password")
  if (
    has("hostname") &&
    body.hostname !== null &&
    typeof body.hostname !== "string"
  )
    throw badRequest("Bad hostname")
  return json(
    await configureSite(
      env,
      slug,
      {
        ...(typeof body.spa === "boolean" ? { spa: body.spa } : {}),
        ...(has("password")
          ? { password: body.password as string | null }
          : {}),
        ...(has("hostname")
          ? { hostname: body.hostname as string | null }
          : {}),
      },
      requestHost(c.req.raw)
    )
  )
})

sitesRoutes.delete("/", async (c) => {
  const principal = c.get("principal")
  requireScope(principal, "api")
  const slug = slugOf(c.req.query("slug"))
  guardWrite(principal, slug)
  return json(
    await deleteSite(c.env, slug, { purge: c.req.query("purge") === "1" })
  )
})
