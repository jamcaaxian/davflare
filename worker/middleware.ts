import type { Context, MiddlewareHandler } from "hono"
import {
  clearSessionCookies,
  buildSessionCookie,
  refreshSession,
  resolvePrincipal,
  touchLastUsed,
} from "./core/auth"
import { assertSameOrigin } from "./core/auth/csrf"
import { isSessionOwner } from "./core/auth/principal"
import { SESSION_TTL_MS } from "./core/auth/sessions"
import { loadFeatureFlags } from "./core/flags"
import { featureDisabled } from "./core/http"
import { randomHex } from "./core/security"
import type { AppEnv } from "./hono"

/** Run work after the response without blocking it (awaits directly when there is no ctx, e.g. unit tests). */
export function runInBackground(
  c: Context<AppEnv>,
  work: Promise<unknown>
): void {
  const guarded = work.catch((error: unknown) => {
    console.log(
      JSON.stringify({
        level: "error",
        msg: "background task failed",
        error: String(error),
      })
    )
  })
  try {
    c.executionCtx.waitUntil(guarded)
  } catch {
    void guarded
  }
}

/** Headers of fetched responses can be immutable; copy before appending. */
function appendHeaders(
  c: Context<AppEnv>,
  name: string,
  values: string[]
): void {
  if (values.length === 0) return
  try {
    for (const value of values) c.res.headers.append(name, value)
  } catch {
    const res = new Response(c.res.body, c.res)
    for (const value of values) res.headers.append(name, value)
    c.res = res
  }
}

export const requestContext: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set("requestId", c.req.header("cf-ray") ?? randomHex(8))
  await next()
}

/**
 * Resolve the principal (and feature flags) for /api, /webdav and /mcp. After the handler ran:
 * slide the session expiry, clear stale session cookies, record token usage.
 */
export const authenticate: MiddlewareHandler<AppEnv> = async (c, next) => {
  const flags = await loadFeatureFlags(c.env.BUCKET)
  c.set("flags", flags)
  const auth = await resolvePrincipal(c.req.raw, c.env, flags)
  c.set("principal", auth.principal)
  c.set("token", auth.token)
  c.set("session", auth.session)

  await next()

  // A handler that set its own cookie (login/logout) owns the session cookie for this response.
  if (c.res.headers.has("Set-Cookie")) {
    if (auth.token) runInBackground(c, touchLastUsed(c.env.BUCKET, auth.token))
    return
  }
  const url = new URL(c.req.url)
  if (auth.session && auth.refreshSession && auth.sessionCookieValue) {
    runInBackground(c, refreshSession(c.env.BUCKET, auth.session))
    appendHeaders(c, "Set-Cookie", [
      buildSessionCookie(url, auth.sessionCookieValue, SESSION_TTL_MS / 1000),
    ])
  } else if (auth.clearSessionCookie) {
    appendHeaders(c, "Set-Cookie", clearSessionCookies(url))
  }
  if (auth.token) runInBackground(c, touchLastUsed(c.env.BUCKET, auth.token))
}

/** `/webdav` with the `webdav` flag off: 404 for everyone except the web app's session. */
export const gateWebdav: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.get("flags").webdav && !isSessionOwner(c.get("principal")))
    return featureDisabled()
  await next()
}

/** `/mcp` needs both the `mcp` and the `apiKey` flags. */
export const gateMcp: MiddlewareHandler<AppEnv> = async (c, next) => {
  const flags = c.get("flags")
  if (!flags.mcp || !flags.apiKey) return featureDisabled()
  await next()
}

/** Cookie-authenticated unsafe requests must come from our own origin. */
export const csrfProtection: MiddlewareHandler<AppEnv> = async (c, next) => {
  assertSameOrigin(c.req.raw, c.get("principal"))
  await next()
}
