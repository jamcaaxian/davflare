/**
 * `GET /api/setup` — post-deploy health check (shared/api/setup.ts). Owner only; tokens get 401.
 * Probes go through the Worker's own entry, imported lazily to avoid an import cycle
 * (index → app → routes/setup → index).
 */
import { requireOwner } from "../core/auth"
import { json } from "../core/http"
import { createRouter } from "../hono"
import { runSetupChecks, type Dispatch } from "../services/setup"

export const setupRoutes = createRouter()

setupRoutes.get("/", async (c) => {
  requireOwner(c.get("principal"))
  // Hono types its own ExecutionContext; at runtime it is the Workers context object.
  const executionCtx = c.executionCtx as unknown as ExecutionContext
  const dispatch: Dispatch = async (request) => {
    const { default: entry } = await import("../index")
    return entry.fetch(
      request as Parameters<typeof entry.fetch>[0],
      c.env,
      executionCtx
    )
  }
  const report = await runSetupChecks({
    env: c.env,
    request: c.req.raw,
    dispatch,
  })
  return json(report, 200, { "Cache-Control": "no-store" })
})
