import { Hono } from "hono"
import type { FeatureFlags } from "@shared/api/config"
import type { LoadedToken, Principal, SessionRecord } from "./core/auth"
import type { Env } from "./env"

/** Hono generics shared by every router. */
export type AppEnv = {
  Bindings: Env
  Variables: {
    requestId: string
    /** Resolved for /api, /webdav and /mcp (see worker/middleware.ts). */
    principal: Principal
    /** The token record behind a token principal. */
    token: LoadedToken | undefined
    /** The session record behind a session principal. */
    session: SessionRecord | undefined
    flags: FeatureFlags
  }
}

/** A sub-router mounted by worker/app.ts. */
export function createRouter(): Hono<AppEnv> {
  return new Hono<AppEnv>()
}
