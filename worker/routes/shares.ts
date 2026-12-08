/**
 * `/api/shares` (owner or token scope "api") and the public `/share/{token}` surface.
 * Contract: shared/api/shares.ts (legacy/functions/api/shares.ts + share/[[token]].ts, docs/API.md).
 */
import type { Context } from "hono"
import { SHARE_TEXT_PREVIEW_MAX_BYTES } from "@shared/api/shares"
import { isWithinRoot, normalizeKey } from "@shared/paths"
import type { Principal } from "../core/auth"
import { assertWithinRoot, requireScope, requireWritable } from "../core/auth"
import { withUtf8Charset } from "../core/contentType"
import { contentDisposition } from "../core/disposition"
import {
  badRequest,
  HttpError,
  json,
  noContent,
  unauthorized,
} from "../core/http"
import { isRecord, readJson } from "../core/validate"
import type { AppEnv } from "../hono"
import { createRouter } from "../hono"
import {
  renderExtractForm,
  renderShareLanding,
  isPlainText,
} from "../pages/share"
import { pageLang } from "../pages/shell"
import { archiveKey } from "../services/archive"
import {
  buildShareCookie,
  checkShareAccess,
  createShareForKey,
  isShareExpired,
  isShareToken,
  listShares,
  loadShare,
  requiredCode,
  revokeShare,
  shareCookiePath,
  shareName,
  verifyCodeAttempt,
  withShareTargets,
  type ShareRecord,
} from "../services/shares"

/* ------------------------------------------------------------------------------------------ */
/* /api/shares                                                                                 */

/** Legacy answered every unauthorised call with a plain "Unauthorized". */
function requireShareAccess(principal: Principal): void {
  if (principal.kind === "public") throw unauthorized()
  requireScope(principal, "api")
}

function tokenRoot(principal: Principal): string | null {
  return principal.kind === "token" ? principal.root : null
}

export const sharesApiRoutes = createRouter()

sharesApiRoutes.get("/", async (c) => {
  const principal = c.get("principal")
  requireShareAccess(principal)
  const root = tokenRoot(principal)
  const shares = await listShares(c.env.BUCKET, new URL(c.req.url).origin)
  const visible = root
    ? shares.filter((share) => isWithinRoot(share.key, root))
    : shares
  return json(await withShareTargets(c.env.BUCKET, visible))
})

sharesApiRoutes.post("/", async (c) => {
  const principal = c.get("principal")
  requireShareAccess(principal)
  requireWritable(principal)
  const body = await readJson(c.req.raw, 16 * 1024)
  if (!isRecord(body)) throw badRequest()

  // Folders may be given with a trailing slash ("folder/" ≡ "folder"), like /api/archive.
  const normalized = normalizeKey(typeof body.key === "string" ? body.key : "")
  if (!normalized.ok) throw badRequest()
  assertWithinRoot(principal, normalized.key)
  const share = await createShareForKey(
    c.env,
    {
      key: normalized.key,
      expiresInHours: body.expiresInHours,
      extractCode: body.extractCode,
    },
    new URL(c.req.url).origin
  )
  return json(share)
})

sharesApiRoutes.delete("/", async (c) => {
  const principal = c.get("principal")
  requireShareAccess(principal)
  requireWritable(principal)
  const token = new URL(c.req.url).searchParams.get("token")
  if (!token) throw badRequest()
  const root = tokenRoot(principal)
  if (root) {
    const record = await loadShare(c.env.BUCKET, token)
    if (record && !isWithinRoot(record.key, root)) {
      throw new HttpError(
        403,
        "outside_root",
        "This token is limited to another folder"
      )
    }
  }
  await revokeShare(c.env.BUCKET, token)
  return noContent()
})

/* ------------------------------------------------------------------------------------------ */
/* /share/{token} (public)                                                                     */

const NOT_FOUND_MESSAGE = "分享链接不存在或已撤销"
const EXPIRED_MESSAGE = "分享链接已过期"

function plain(message: string, status: number, head: boolean): Response {
  return new Response(head ? null : message, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}

/**
 * Raw bytes come from the uploader: nothing may run on our origin. `sandbox` puts any document in
 * an opaque origin; PDF is the one exception because Chrome refuses to render PDFs in sandboxed
 * documents (the PDF viewer runs no page scripts of ours).
 */
function hardenRawResponse(headers: Headers, contentType: string): void {
  headers.set("X-Content-Type-Options", "nosniff")
  const type = contentType.split(";")[0]!.trim().toLowerCase()
  if (type !== "application/pdf")
    headers.set("Content-Security-Policy", "sandbox")
}

/** Types a browser can show inline from `?raw=1`; everything else is downloaded. */
function isInlineType(contentType: string): boolean {
  const type = contentType.split(";")[0]!.trim().toLowerCase()
  return (
    type.startsWith("image/") ||
    type.startsWith("video/") ||
    type.startsWith("audio/") ||
    type === "application/pdf" ||
    type.startsWith("text/")
  )
}

/** Same-share links keep a `?code=` the visitor arrived with (legacy direct links). */
function actionHref(
  url: URL,
  token: string,
  extra: Record<string, string>
): string {
  const params = new URLSearchParams(extra)
  const code = url.searchParams.get("code")
  if (code) params.set("code", code)
  const query = params.toString()
  return `${shareCookiePath(token)}${query ? `?${query}` : ""}`
}

function contentRange(object: R2ObjectBody): { start: number; end: number } {
  let start = 0
  let end = object.size - 1
  const range = object.range
  if (range) {
    if ("suffix" in range && range.suffix !== undefined) {
      start = Math.max(object.size - range.suffix, 0)
    } else {
      start = ("offset" in range && range.offset) || 0
      const length = ("length" in range && range.length) || object.size - start
      end = Math.min(start + length - 1, object.size - 1)
    }
  }
  return { start, end }
}

function hasBody(object: R2Object | R2ObjectBody): object is R2ObjectBody {
  return "body" in object && object.body instanceof ReadableStream
}

async function getWithRange(
  bucket: R2Bucket,
  key: string,
  request: Request
): Promise<R2ObjectBody | R2Object | null> {
  if (!request.headers.has("Range")) return bucket.get(key)
  try {
    return await bucket.get(key, { range: request.headers })
  } catch {
    // An unsatisfiable or malformed Range falls back to the whole object (200).
    return bucket.get(key)
  }
}

async function shareGet(c: Context<AppEnv>): Promise<Response> {
  const request = c.req.raw
  const head = request.method === "HEAD"
  const token = c.req.param("token") ?? ""
  const url = new URL(request.url)
  const lang = pageLang(request)

  const record = isShareToken(token)
    ? await loadShare(c.env.BUCKET, token)
    : null
  if (!record) return plain(NOT_FOUND_MESSAGE, 404, head)
  if (isShareExpired(record)) return plain(EXPIRED_MESSAGE, 410, head)

  const gate = await checkShareAccess(c.env, request, token, record)
  if (!gate.ok) {
    if (head)
      return new Response(null, { status: gate.status === 429 ? 429 : 403 })
    return renderExtractForm(
      lang,
      shareCookiePath(token),
      gate.status === 200
        ? "initial"
        : gate.status === 403
          ? "incorrect"
          : "limited"
    )
  }
  // A correct `?code=` also gets the cookie, so previews and video seeks stop re-sending the code.
  const extraHeaders = new Headers()
  if (gate.codeFromQuery)
    extraHeaders.append(
      "Set-Cookie",
      await buildShareCookie(c.env, url, token, requiredCode(record))
    )

  const wantsDownload = url.searchParams.get("download") === "1"
  const wantsRaw = url.searchParams.get("raw") === "1"
  const response = record.isDir
    ? await serveFolder(c, record, token, {
        head,
        wantsDownload,
        wantsRaw,
        lang,
        url,
      })
    : await serveFile(c, record, token, {
        head,
        wantsDownload,
        wantsRaw,
        lang,
        url,
      })
  if ([...extraHeaders].length === 0) return response
  const merged = new Response(response.body, response)
  extraHeaders.forEach((value, name) => merged.headers.append(name, value))
  return merged
}

interface ServeOptions {
  head: boolean
  wantsDownload: boolean
  wantsRaw: boolean
  lang: ReturnType<typeof pageLang>
  url: URL
}

const LANDING_HEAD_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
}

async function serveFolder(
  c: Context<AppEnv>,
  record: ShareRecord,
  token: string,
  options: ServeOptions
): Promise<Response> {
  const name = shareName(record)
  if (!options.wantsDownload && !options.wantsRaw) {
    if (options.head)
      return new Response(null, { headers: LANDING_HEAD_HEADERS })
    return renderShareLanding({
      lang: options.lang,
      name,
      isDir: true,
      contentType: "application/x-directory",
      size: null,
      createdAt: record.createdAt ?? null,
      expiresAt: record.expiresAt ?? null,
      downloadHref: actionHref(options.url, token, { download: "1" }),
      previewHref: "",
    })
  }
  const headers = new Headers({
    "Content-Type": "application/zip",
    "Cache-Control": "no-store",
    "Content-Disposition": contentDisposition(
      `${name}.zip`,
      "attachment",
      "download.zip"
    ),
  })
  hardenRawResponse(headers, "application/zip")
  if (options.head) return new Response(null, { headers })
  const archive = await archiveKey(c.env, record.key)
  return new Response(archive.stream, { headers })
}

async function serveFile(
  c: Context<AppEnv>,
  record: ShareRecord,
  token: string,
  options: ServeOptions
): Promise<Response> {
  const bucket = c.env.BUCKET
  const name = shareName(record)

  if (!options.wantsDownload && !options.wantsRaw) {
    if (options.head)
      return new Response(null, { headers: LANDING_HEAD_HEADERS })
    const object = await bucket.head(record.key)
    if (!object) return plain("File not found", 404, false)
    const contentType =
      object.httpMetadata?.contentType || "application/octet-stream"
    let textBody: string | null = null
    let textTruncated = false
    if (isPlainText(contentType)) {
      const truncated = object.size > SHARE_TEXT_PREVIEW_MAX_BYTES
      const body = await bucket.get(
        record.key,
        truncated
          ? { range: { offset: 0, length: SHARE_TEXT_PREVIEW_MAX_BYTES } }
          : {}
      )
      if (!body || !hasBody(body)) return plain("File not found", 404, false)
      textBody = await body.text()
      // A cut multi-byte character decodes to U+FFFD at the end; drop it.
      if (truncated) textBody = textBody.replace(/�+$/, "")
      textTruncated = truncated
    }
    return renderShareLanding({
      lang: options.lang,
      name,
      isDir: false,
      contentType,
      size: object.size,
      createdAt: record.createdAt ?? null,
      expiresAt: record.expiresAt ?? null,
      downloadHref: actionHref(options.url, token, { download: "1" }),
      previewHref: actionHref(options.url, token, { raw: "1" }),
      textBody,
      textTruncated,
    })
  }

  const object = options.head
    ? await bucket.head(record.key)
    : await getWithRange(bucket, record.key, c.req.raw)
  if (!object) return plain("File not found", 404, options.head)

  const headers = new Headers()
  object.writeHttpMetadata(headers)
  const contentType = withUtf8Charset(
    object.httpMetadata?.contentType || "application/octet-stream"
  )
  headers.set("Content-Type", contentType)
  headers.set("Cache-Control", "no-store")
  headers.set("Accept-Ranges", "bytes")
  headers.set("ETag", object.httpEtag)
  hardenRawResponse(headers, contentType)
  const disposition =
    options.wantsDownload || !isInlineType(contentType)
      ? "attachment"
      : "inline"
  headers.set(
    "Content-Disposition",
    contentDisposition(name, disposition, "download")
  )

  if (options.head || !hasBody(object)) {
    headers.set("Content-Length", String(object.size))
    return new Response(null, { headers })
  }
  if (c.req.raw.headers.has("Range") && object.range !== undefined) {
    const { start, end } = contentRange(object)
    headers.set("Content-Range", `bytes ${start}-${end}/${object.size}`)
    headers.set("Content-Length", String(end - start + 1))
    return new Response(object.body, { status: 206, headers })
  }
  headers.set("Content-Length", String(object.size))
  return new Response(object.body, { headers })
}

async function readFormCode(request: Request): Promise<string> {
  const type = (request.headers.get("Content-Type") || "").toLowerCase()
  if (!type.includes("application/x-www-form-urlencoded")) return ""
  try {
    const text = await request.text()
    if (text.length > 4096) return ""
    return (new URLSearchParams(text).get("code") || "").trim()
  } catch {
    return ""
  }
}

async function sharePost(c: Context<AppEnv>): Promise<Response> {
  const request = c.req.raw
  const token = c.req.param("token") ?? ""
  const lang = pageLang(request)
  const record = isShareToken(token)
    ? await loadShare(c.env.BUCKET, token)
    : null
  if (!record) return plain(NOT_FOUND_MESSAGE, 404, false)
  if (isShareExpired(record)) return plain(EXPIRED_MESSAGE, 410, false)

  const target = shareCookiePath(token)
  const required = requiredCode(record)
  if (!required)
    return new Response(null, { status: 303, headers: { Location: target } })

  const provided = await readFormCode(request)
  if (!provided) return renderExtractForm(lang, target, "initial")
  const verdict = await verifyCodeAttempt(
    c.env,
    request,
    token,
    required,
    provided
  )
  if (verdict !== "ok")
    return renderExtractForm(
      lang,
      target,
      verdict === "limited" ? "limited" : "incorrect"
    )

  // Correct: a Path-scoped HttpOnly cookie, then a clean URL (the code never lands in history/logs).
  const headers = new Headers({ Location: target, "Cache-Control": "no-store" })
  headers.append(
    "Set-Cookie",
    await buildShareCookie(c.env, new URL(request.url), token, required)
  )
  return new Response(null, { status: 303, headers })
}

/** Mounted at `/share` WITHOUT the authenticate middleware (public). */
export const sharePublicRoutes = createRouter()
// Hono answers HEAD with the GET handler (body stripped); shareGet keeps HEAD cheap itself.
sharePublicRoutes.get("/:token", shareGet)
sharePublicRoutes.post("/:token", sharePost)
