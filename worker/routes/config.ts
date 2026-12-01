/**
 * Feature flags (shared/api/config.ts, legacy/functions/api/config.ts).
 * GET: owner only (tokens 401). PATCH/PUT: owner only; any request presenting an API key gets 403
 * "API keys cannot change feature flags" (even an invalid one — legacy behaviour).
 */
import type { ConfigResponse, FeatureFlags } from "@shared/api/config"
import type { Context } from "hono"
import { extractBearerToken, requireOwner } from "../core/auth"
import {
  loadFeatureFlags,
  normalizeFeatureFlags,
  parseConfigPatch,
  saveFeatureFlags,
} from "../core/flags"
import { normalizeSitesHost } from "../core/hosts"
import { badRequest, HttpError, json, unauthorized } from "../core/http"
import { readJson } from "../core/validate"
import type { Env } from "../env"
import { createRouter, type AppEnv } from "../hono"
import { retentionDays } from "../services/trash"

export const configRoutes = createRouter()

function configBody(env: Env, flags: FeatureFlags): ConfigResponse {
  return {
    username: env.WEBDAV_USERNAME || "",
    publicRead: env.WEBDAV_PUBLIC_READ === "1",
    sitesHost: normalizeSitesHost(env.SITES_HOST) || null,
    trashRetentionDays: retentionDays(env),
    ...flags,
  }
}

configRoutes.get("/", async (c) => {
  requireOwner(c.get("principal"))
  return json(configBody(c.env, await loadFeatureFlags(c.env.BUCKET)))
})

async function patchConfig(c: Context<AppEnv>): Promise<Response> {
  const principal = c.get("principal")
  if (principal.kind !== "owner") {
    if (principal.kind === "token" || extractBearerToken(c.req.raw)) {
      throw new HttpError(
        403,
        "forbidden",
        "API keys cannot change feature flags"
      )
    }
    throw unauthorized()
  }
  const parsed = parseConfigPatch(await readJson(c.req.raw))
  if (!parsed.ok) throw badRequest(parsed.error)
  const current = await loadFeatureFlags(c.env.BUCKET)
  const next = normalizeFeatureFlags({ ...current, ...parsed.patch })
  await saveFeatureFlags(c.env.BUCKET, next)
  return json(configBody(c.env, next))
}

configRoutes.patch("/", patchConfig)
configRoutes.put("/", patchConfig)
