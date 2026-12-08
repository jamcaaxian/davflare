/**
 * WebDAV (class 1 and 2) at `/webdav`, mounted by worker/app.ts after principal resolution, the
 * `webdav` feature-flag gate and CSRF checks (worker/middleware.ts).
 *
 * Access:
 *   - OPTIONS, the `/webdav` → `/webdav/` redirect and v1 thumbnails (`GET/HEAD
 *     /webdav/_$flaredrive$/thumbnails/{digest}.png`) are public.
 *   - Owner credentials unset ⇒ 403 "WebDAV protocol is not enabled" (fail closed).
 *   - `WEBDAV_PUBLIC_READ=1` ⇒ anonymous GET/HEAD/PROPFIND.
 *   - Owner (session or Basic) ⇒ everything.
 *   - A signed file link (`?exp=…&sig=…`, core/auth/fileLinks.ts) ⇒ GET/HEAD of that one file until
 *     it expires, whoever asks; a wrong or expired link is 403 even for the owner.
 *   - Token with scope `webdav` (its secret as the Basic password, any username) ⇒ everything
 *     inside its `root`; read-only tokens only read; ancestors of the root are listable.
 *   - Anything else ⇒ 401 with the legacy realm.
 * Every response carries the CORS headers browser-based clients (Obsidian Remotely Save) need.
 */
import { assertWithinRoot, canSee, type Principal } from "../core/auth"
import { assertFileLink, hasFileLink } from "../core/auth/fileLinks"
import { hasOwnerCredentials } from "../core/auth/ownerKey"
import { clientAborted, HttpError, isClientAbort } from "../core/http"
import { isInternalKey } from "../core/paths"
import { Storage } from "../core/storage"
import type { Env } from "../env"
import { createRouter } from "../hono"
import {
  BASIC_REALM,
  DAV_CLASS,
  DAV_MOUNT,
  davError,
  keyFromDavPath,
  methodNotAllowed,
  READ_METHODS,
  SUPPORTED_METHODS,
  type DavContext,
} from "./context"
import { handleCopyMove } from "./methods/copymove"
import { handleDelete } from "./methods/delete"
import { handleGet } from "./methods/get"
import { handleLock, handleUnlock } from "./methods/lock"
import { handleMkcol } from "./methods/mkcol"
import { handlePost } from "./methods/post"
import { handlePropfind } from "./methods/propfind"
import { handleProppatch } from "./methods/proppatch"
import { handlePut } from "./methods/put"
import { isV1ThumbnailKey } from "./methods/shared"

const CORS_ALLOW_HEADERS = [
  "authorization",
  "content-type",
  "depth",
  "overwrite",
  "destination",
  "range",
  "if",
  "if-match",
  "if-none-match",
  "if-modified-since",
  "if-unmodified-since",
  "if-range",
  "lock-token",
  "timeout",
  "fd-thumbnail",
  "x-oc-mtime",
  "x-file-mtime",
  // Obsidian Remotely Save sends Cache-Control: no-cache on every request; without these the
  // preflight of fetch-based clients (older mobile builds, browsers) fails.
  "cache-control",
  "pragma",
].join(", ")

const CORS_EXPOSE_HEADERS = [
  "content-type",
  "content-length",
  "dav",
  "etag",
  "last-modified",
  "location",
  "date",
  "content-range",
  "lock-token",
  "x-oc-mtime",
].join(", ")

export const webdavRoutes = createRouter()
webdavRoutes.all("*", (c) =>
  handleWebdavRequest(c.req.raw, c.env, c.get("principal"))
)

/** The whole WebDAV surface for one request (exported for tests that need a custom env). */
export async function handleWebdavRequest(
  request: Request,
  env: Env,
  principal: Principal
): Promise<Response> {
  let response: Response
  try {
    response = await dispatch(request, env, principal)
  } catch (error) {
    response = errorResponse(
      isClientAbort(request, error) ? clientAborted(request) : error
    )
  }
  const result = withCors(response, request)
  // A signed link is a credential in the URL: keep it out of Referer headers.
  if (hasFileLink(new URL(request.url)))
    result.headers.set("Referrer-Policy", "no-referrer")
  return result
}

function optionsResponse(): Response {
  return new Response(null, {
    status: 200,
    headers: {
      Allow: SUPPORTED_METHODS.join(", "),
      DAV: DAV_CLASS,
      "MS-Author-Via": "DAV",
    },
  })
}

function authorize(
  method: string,
  key: string,
  env: Env,
  principal: Principal
): void {
  if (!env.WEBDAV_USERNAME || !env.WEBDAV_PASSWORD) {
    throw new HttpError(403, "not_enabled", "WebDAV protocol is not enabled")
  }
  const read = READ_METHODS.has(method)
  if (read && env.WEBDAV_PUBLIC_READ === "1") return
  if (principal.kind === "owner") return
  if (principal.kind === "token" && principal.scopes.includes("webdav")) {
    if (read) {
      if (!canSee(principal, key))
        throw new HttpError(
          403,
          "outside_root",
          "This token is limited to another folder"
        )
      return
    }
    if (principal.readOnly)
      throw new HttpError(403, "read_only", "This token is read-only")
    assertWithinRoot(principal, key)
    return
  }
  throw new HttpError(401, "unauthorized", "Unauthorized", {
    headers: { "WWW-Authenticate": BASIC_REALM },
  })
}

async function dispatch(
  request: Request,
  env: Env,
  principal: Principal
): Promise<Response> {
  const url = new URL(request.url)
  if (url.pathname === DAV_MOUNT) {
    const location = new URL(url)
    location.pathname = `${DAV_MOUNT}/`
    return new Response(null, {
      status: 307,
      headers: { Location: location.toString() },
    })
  }
  const parsed = keyFromDavPath(url.pathname)
  if (!parsed) throw davError(400, "Bad Request")
  const method = request.method.toUpperCase()
  const { key, trailingSlash } = parsed

  const thumbnail = isV1ThumbnailKey(key)
  if (
    isInternalKey(key) &&
    !(thumbnail && ["GET", "HEAD", "PUT"].includes(method))
  )
    throw davError(404, "Not Found")
  if (method === "OPTIONS") return optionsResponse()
  const read = method === "GET" || method === "HEAD"
  if (read && hasFileLink(url)) {
    // A signed file link stands on its own: that one file, read-only, until it expires.
    if (!hasOwnerCredentials(env))
      throw new HttpError(403, "not_enabled", "WebDAV protocol is not enabled")
    if (trailingSlash || key === "") throw davError(404, "Not Found")
    await assertFileLink(env, key, url)
  } else if (!(thumbnail && read)) {
    authorize(method, key, env, principal)
  }

  const ctx: DavContext = {
    request,
    env,
    url,
    key,
    trailingSlash,
    principal,
    storage: new Storage(env.BUCKET),
  }
  switch (method) {
    case "GET":
      return handleGet(ctx)
    case "HEAD":
      return handleGet(ctx, true)
    case "PUT":
      return handlePut(ctx)
    case "POST":
      return handlePost(ctx)
    case "DELETE":
      return handleDelete(ctx)
    case "MKCOL":
      return handleMkcol(ctx)
    case "PROPFIND":
      return handlePropfind(ctx)
    case "PROPPATCH":
      return handleProppatch(ctx)
    case "COPY":
      return handleCopyMove(ctx, false)
    case "MOVE":
      return handleCopyMove(ctx, true)
    case "LOCK":
      return handleLock(ctx)
    case "UNLOCK":
      return handleUnlock(ctx)
    default:
      throw methodNotAllowed()
  }
}

function errorResponse(error: unknown): Response {
  if (error instanceof HttpError) {
    const headers = new Headers(error.headers)
    headers.set("Content-Type", "text/plain; charset=utf-8")
    if (error.status === 401 && !headers.has("WWW-Authenticate"))
      headers.set("WWW-Authenticate", BASIC_REALM)
    return new Response(error.message, { status: error.status, headers })
  }
  console.log(
    JSON.stringify({
      level: "error",
      msg: "webdav request failed",
      error:
        error instanceof Error
          ? `${error.name}: ${error.message}`
          : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    })
  )
  return new Response("Internal Server Error", {
    status: 500,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  })
}

function withCors(response: Response, request: Request): Response {
  let result = response
  const set = (name: string, value: string) => result.headers.set(name, value)
  try {
    set("Access-Control-Allow-Origin", request.headers.get("Origin") ?? "*")
  } catch {
    // Immutable headers (e.g. a fetched response): copy once, then decorate.
    result = new Response(response.body, response)
    set("Access-Control-Allow-Origin", request.headers.get("Origin") ?? "*")
  }
  set("Access-Control-Allow-Methods", SUPPORTED_METHODS.join(", "))
  set("Access-Control-Allow-Headers", CORS_ALLOW_HEADERS)
  set("Access-Control-Expose-Headers", CORS_EXPOSE_HEADERS)
  set("Access-Control-Allow-Credentials", "false")
  set("Access-Control-Max-Age", "86400")
  if (request.headers.has("Origin")) result.headers.append("Vary", "Origin")
  return result
}
