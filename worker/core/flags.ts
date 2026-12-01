import {
  DEFAULT_FEATURE_FLAGS,
  FEATURE_FLAG_NAMES,
  type FeatureFlagName,
  type FeatureFlags,
} from "@shared/api/config"
import { R2_KEYS } from "@shared/constants"
import { TtlCache } from "./cache"

/** Flags are read on most requests; cache for 5 s per isolate, invalidate on write. */
const flagsCache = new TtlCache<"flags", FeatureFlags>(5_000, 1)

export function normalizeFeatureFlags(raw: unknown): FeatureFlags {
  const src =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {}
  const pick = (key: FeatureFlagName): boolean =>
    typeof src[key] === "boolean"
      ? (src[key] as boolean)
      : DEFAULT_FEATURE_FLAGS[key]
  return {
    webdav: pick("webdav"),
    mcp: pick("mcp"),
    apiKey: pick("apiKey"),
    sites: pick("sites"),
    imageHost: pick("imageHost"),
  }
}

/** Legacy validation messages are part of the contract (legacy apiKeysConfig.test.ts). */
export function parseConfigPatch(
  body: unknown
): { ok: true; patch: Partial<FeatureFlags> } | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "body must be an object" }
  }
  const src = body as Record<string, unknown>
  const patch: Partial<FeatureFlags> = {}
  let any = false
  for (const key of FEATURE_FLAG_NAMES) {
    if (src[key] === undefined) continue
    if (typeof src[key] !== "boolean")
      return { ok: false, error: `${key} must be a boolean` }
    patch[key] = src[key] as boolean
    any = true
  }
  if (!any) return { ok: false, error: "no flags to update" }
  return { ok: true, patch }
}

export async function loadFeatureFlags(
  bucket: R2Bucket
): Promise<FeatureFlags> {
  return flagsCache.getOrLoad("flags", async () => {
    const object = await bucket.get(R2_KEYS.config)
    if (object === null) return { ...DEFAULT_FEATURE_FLAGS }
    try {
      return normalizeFeatureFlags(await object.json())
    } catch {
      return { ...DEFAULT_FEATURE_FLAGS }
    }
  })
}

export async function saveFeatureFlags(
  bucket: R2Bucket,
  flags: FeatureFlags
): Promise<void> {
  await bucket.put(R2_KEYS.config, JSON.stringify(flags), {
    httpMetadata: { contentType: "application/json" },
  })
  flagsCache.set("flags", { ...flags })
}
