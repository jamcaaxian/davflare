/**
 * Image host service — CONTRACT STUB. Implemented by the sharing slice (wave 2).
 * Consumers: `/api/images` (sharing slice) and the SITES_HOST dispatcher `handleSitesHostRequest`
 * (sites slice), which routes `GET/HEAD /i/{id}` here.
 *
 * Objects: `_$flaredrive$/img/{32hex}` with `customMetadata { name, contentType }`
 * (legacy/functions/_images.ts, legacy/functions/api/images.ts).
 */
import { notImplemented } from "../../core/http"
import type { Env } from "../../env"

/**
 * Serve one public image (`GET`/`HEAD` `https://<SITES_HOST>/i/{id}`). Checks the `imageHost` feature
 * flag itself (404 when off), keeps the legacy hardening (SVG as attachment + nosniff) and caching.
 */
export async function serveImageHost(_request: Request, _env: Env, _id: string): Promise<Response> {
  throw notImplemented("images.serveImageHost")
}
