/**
 * Owner feature flags (legacy contract, stored at `_$flaredrive$/config.json`).
 *
 * GET   /api/config   owner → 200 ConfigResponse | 401 (tokens get 401)
 * PATCH /api/config   owner, ConfigPatchRequest → 200 ConfigResponse
 *                     | 400 (text: "Bad Request" | "body must be an object" | "<flag> must be a boolean"
 *                            | "no flags to update") | 401 | 403 for tokens
 *                     ("API keys cannot change feature flags"). PUT is an alias of PATCH.
 */

export type FeatureFlagName =
  "webdav" | "mcp" | "apiKey" | "sites" | "imageHost"

export type FeatureFlags = Record<FeatureFlagName, boolean>

export const FEATURE_FLAG_NAMES: readonly FeatureFlagName[] = [
  "webdav",
  "mcp",
  "apiKey",
  "sites",
  "imageHost",
]

/** Every switch is on until the owner persists otherwise. */
export const DEFAULT_FEATURE_FLAGS: Readonly<FeatureFlags> = {
  webdav: true,
  mcp: true,
  apiKey: true,
  sites: true,
  imageHost: true,
}

export interface ConfigResponse extends FeatureFlags {
  username: string
  /** WEBDAV_PUBLIC_READ === "1" */
  publicRead: boolean
  /** Normalised SITES_HOST (lower case, no trailing dot) or null. */
  sitesHost: string | null
  /** v2: TRASH_RETENTION_DAYS (default 30); negative = never purged, 0 = purged on the next pass. */
  trashRetentionDays: number
}

export type ConfigPatchRequest = Partial<FeatureFlags>
