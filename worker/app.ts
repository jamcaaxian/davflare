/**
 * The Hono application for app paths (/api, /webdav, /mcp, /share, /collect).
 * Middleware order: request id → error boundary → principal (+flags) → feature gates → CSRF → route.
 * Public surfaces (/share, /collect) skip authentication; their routers handle their own access.
 */
import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import {
  apiErrorResponse,
  clientAborted,
  HttpError,
  isClientAbort,
  json,
  notFound,
  textErrorResponse,
} from "./core/http"
import type { AppEnv } from "./hono"
import { mcpRoutes } from "./mcp"
import {
  authenticate,
  csrfProtection,
  gateMcp,
  gateWebdav,
  requestContext,
} from "./middleware"
import { archiveRoutes } from "./routes/archive"
import { authRoutes } from "./routes/auth"
import { collectApiRoutes, collectPublicRoutes } from "./routes/collect"
import { configRoutes } from "./routes/config"
import { filesRoutes } from "./routes/files"
import { imagesRoutes } from "./routes/images"
import { keysRoutes } from "./routes/keys"
import { passkeysRoutes } from "./routes/passkeys"
import { photosRoutes } from "./routes/photos"
import { setupRoutes } from "./routes/setup"
import { sharePublicRoutes, sharesApiRoutes } from "./routes/shares"
import { sitesRoutes } from "./routes/sites"
import { thumbsRoutes } from "./routes/thumbs"
import { trashRoutes } from "./routes/trash"
import { uploadRoutes } from "./routes/uploads"
import { usageRoutes } from "./routes/usage"
import { webdavRoutes } from "./webdav"

function isApiSurface(pathname: string): boolean {
  return (
    pathname.startsWith("/api/") ||
    pathname === "/api" ||
    pathname === "/mcp" ||
    pathname.startsWith("/mcp/")
  )
}

export function renderError(request: Request, error: unknown): Response {
  let httpError: HttpError
  if (error instanceof HttpError) {
    httpError = error
  } else if (error instanceof HTTPException) {
    httpError = new HttpError(
      error.status,
      error.status >= 500 ? "internal" : "bad_request",
      error.message || undefined
    )
  } else if (isClientAbort(request, error)) {
    httpError = clientAborted(request)
  } else {
    console.log(
      JSON.stringify({
        level: "error",
        msg: "unhandled error",
        path: new URL(request.url).pathname,
        error:
          error instanceof Error
            ? `${error.name}: ${error.message}`
            : String(error),
        stack: error instanceof Error ? error.stack : undefined,
      })
    )
    httpError = new HttpError(500, "internal", "Internal Server Error")
  }
  return isApiSurface(new URL(request.url).pathname)
    ? apiErrorResponse(request, httpError)
    : textErrorResponse(httpError)
}

export function createApp(): Hono<AppEnv> {
  const app = new Hono<AppEnv>()

  app.use("*", requestContext)
  app.onError((error, c) => renderError(c.req.raw, error))
  app.notFound((c) => renderError(c.req.raw, notFound()))

  for (const path of ["/api/*", "/webdav", "/webdav/*", "/mcp", "/mcp/*"]) {
    app.use(path, authenticate)
  }
  app.use("/webdav", gateWebdav)
  app.use("/webdav/*", gateWebdav)
  app.use("/mcp", gateMcp)
  app.use("/mcp/*", gateMcp)
  for (const path of ["/api/*", "/webdav", "/webdav/*", "/mcp", "/mcp/*"]) {
    app.use(path, csrfProtection)
  }

  app.get("/api/health", () => json({ ok: true }))

  // Owner, credentials and configuration
  app.route("/api/auth/passkeys", passkeysRoutes)
  app.route("/api/auth", authRoutes)
  app.route("/api/config", configRoutes)
  app.route("/api/keys", keysRoutes)
  app.route("/api/usage", usageRoutes)
  app.route("/api/setup", setupRoutes)

  // Files
  app.route("/api/upload", uploadRoutes)
  app.route("/api/archive", archiveRoutes)
  app.route("/api/trash", trashRoutes)
  app.route("/api/thumbs", thumbsRoutes)
  app.route("/api/photos", photosRoutes)
  app.route("/api", filesRoutes)

  // Sharing and publishing
  app.route("/api/shares", sharesApiRoutes)
  app.route("/api/collects", collectApiRoutes)
  app.route("/api/images", imagesRoutes)
  app.route("/api/sites", sitesRoutes)
  app.route("/share", sharePublicRoutes)
  app.route("/collect", collectPublicRoutes)

  // Protocols
  app.route("/webdav", webdavRoutes)
  app.route("/mcp", mcpRoutes)

  return app
}
