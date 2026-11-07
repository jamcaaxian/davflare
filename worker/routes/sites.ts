/**
 * Slice: sites. Implements:
 * - `/api/sites` (list/config/delete/publish — all publish pipelines) behind the `sites` flag;
 * - `handleSitesHostRequest`: every request whose Host is SITES_HOST (GET/HEAD only, 405 otherwise):
 *   `/i/{id}` → image host (if `imageHost` flag), `/{slug}/…` → site (if `sites` flag);
 * - `handleCustomSiteRequest`: a custom domain mapped to a slug, served at "/".
 * Contract: legacy/functions/_middleware.ts, _sites.ts, api/sites.ts, sitePages.ts, sitePublish.ts,
 * siteManifest.ts, siteIndex.ts, docs/sites.md; add shared/api/sites.ts. Use worker/core/hosts.ts
 * (hostname helpers + cached lookup) and call `invalidateCustomSiteSlug` when mappings change.
 */
import type { Env } from "../env"
import { placeholderRouter } from "./placeholder"

export const sitesRoutes = placeholderRouter("/api/sites")

const notImplementedResponse = () =>
  new Response("Not Implemented", { status: 501, headers: { "Content-Type": "text/plain; charset=utf-8" } })

/** Every request whose Host is SITES_HOST. */
export const handleSitesHostRequest: (request: Request, env: Env, ctx: ExecutionContext) => Promise<Response> =
  async () => notImplementedResponse()

/** A custom domain mapped to `slug` (lookup already done by worker/index.ts). */
export const handleCustomSiteRequest: (
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  slug: string
) => Promise<Response> = async () => notImplementedResponse()
