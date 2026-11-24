/**
 * Worker bindings and environment variables.
 *
 * Bindings come from wrangler.jsonc. Secrets/vars are optional at the type level because an
 * unconfigured deploy must fail closed rather than crash (see docs/architecture.md §3.3).
 */
export interface AppBindings {
  /** The drive bucket. Every key layout rule lives in worker/core/storage.ts. */
  BUCKET: R2Bucket
  /** Static assets (the SPA). */
  ASSETS: Fetcher
  /** Edge rate limiters; absent in some test setups, so callers treat them as optional. */
  AUTH_LIMITER?: RateLimit
  PUBLIC_LIMITER?: RateLimit
  /** Cloudflare Images (server-side thumbnails). Optional: without it the browser builds them. */
  IMAGES?: ImagesBinding

  /** Owner credentials (secrets). Empty ⇒ owner login is impossible (fail closed). */
  WEBDAV_USERNAME?: string
  WEBDAV_PASSWORD?: string
  /** "1" ⇒ anonymous GET/HEAD/PROPFIND/OPTIONS on /webdav. */
  WEBDAV_PUBLIC_READ?: string
  /** Trash retention in days; default 30, "-1" disables purging. */
  TRASH_RETENTION_DAYS?: string
  /** Hostname (no scheme) that serves published sites and the image host. */
  SITES_HOST?: string
}

export type Env = AppBindings

// Augments the runtime's global `Cloudflare.Env` so `import { env } from "cloudflare:workers"`
// (tests and runtime) is typed with our bindings.
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Cloudflare {
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface Env extends AppBindings {}
  }
}
