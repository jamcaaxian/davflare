/**
 * Worker entry. `assets.run_worker_first` is true, so every request lands here first:
 *
 *   Host == SITES_HOST                     → published sites + image host (GET/HEAD only)
 *   /api /webdav /mcp /share /collect      → the Hono app
 *   Host mapped to a site (cached lookup)  → that site served at "/"
 *   anything else                          → static assets (the SPA; not_found → index.html)
 */
import { createApp, renderError } from "./app"
import { isSitesHost, lookupCustomSiteSlug, requestHost } from "./core/hosts"
import type { Env } from "./env"
import { handleCustomSiteRequest, handleSitesHostRequest } from "./routes/sites"
import { runScheduled } from "./scheduled"

const app = createApp()

const APP_PREFIXES = ["/api", "/webdav", "/mcp", "/share", "/collect"]

export function isAppPath(pathname: string): boolean {
  return APP_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    try {
      const url = new URL(request.url)
      const host = requestHost(request)
      if (isSitesHost(host, env.SITES_HOST)) return await handleSitesHostRequest(request, env, ctx)
      if (isAppPath(url.pathname)) return await app.fetch(request, env, ctx)
      const method = request.method.toUpperCase()
      if (method === "GET" || method === "HEAD") {
        const slug = await lookupCustomSiteSlug(env.BUCKET, host)
        if (slug) return await handleCustomSiteRequest(request, env, ctx, slug)
      }
      return await env.ASSETS.fetch(request)
    } catch (error) {
      return renderError(request, error)
    }
  },
  scheduled: runScheduled,
} satisfies ExportedHandler<Env>
