/**
 * File request links: `/api/collects` (owner or token scope "api") and the anonymous
 * `/collect/{token}` surface. Contract: shared/api/collect.ts (legacy/functions/api/collects.ts,
 * legacy/functions/collect/[[token]].ts, docs/API.md "File request links").
 */
import type { Context } from "hono"
import { R2_KEYS } from "@shared/constants"
import { isWithinRoot, normalizeKey } from "@shared/paths"
import type { Principal } from "../core/auth"
import { assertWithinRoot, requireScope, requireWritable } from "../core/auth"
import {
  badRequest,
  HttpError,
  json,
  noContent,
  notFound,
  unauthorized,
} from "../core/http"
import { allowRequest, clientIp } from "../core/ratelimit"
import { isRecord, readJson } from "../core/validate"
import type { AppEnv } from "../hono"
import { createRouter } from "../hono"
import { renderCollectMessage, renderCollectPage } from "../pages/collect"
import { pageLang } from "../pages/shell"
import { registerMaintenance } from "../scheduled"
import {
  COLLECT_FOLDER_MAX_BYTES,
  COLLECT_MAX_EXPIRY_HOURS,
  DEFAULT_COLLECT_LIMITS,
  abortCollectUpload,
  collectFolderExists,
  collectRecordKey,
  collectStagingPrefix,
  collectStatus,
  collectView,
  isCollectToken,
  isForbiddenCollectFolder,
  loadCollect,
  mutateCollect,
  newCollectToken,
  sanitizeCollectNote,
  saveCollectRecord,
  utf8Length,
  type CollectRecord,
} from "../services/collect"
import { runCollectMaintenance } from "../services/collect/maintenance"
import {
  collectError,
  handleCollectAbort,
  handleCollectComplete,
  handleCollectCreate,
  handleCollectPart,
} from "../services/collect/upload"

registerMaintenance({
  name: "collect.cleanup",
  run: (env) => runCollectMaintenance(env.BUCKET),
})

/* ------------------------------------------------------------------------------------------ */
/* /api/collects                                                                               */

function requireCollectAccess(principal: Principal): void {
  if (principal.kind === "public") throw unauthorized()
  requireScope(principal, "api")
}

function tokenParam(c: Context<AppEnv>): string {
  const token = new URL(c.req.url).searchParams.get("token")
  if (!isCollectToken(token)) throw badRequest()
  return token
}

/** Root-confined tokens may only manage links into their folder. */
async function assertLinkWithinRoot(
  c: Context<AppEnv>,
  token: string
): Promise<void> {
  const principal = c.get("principal")
  if (principal.kind !== "token" || !principal.root) return
  const loaded = await loadCollect(c.env.BUCKET, token)
  if (loaded && !isWithinRoot(loaded.record.folder, principal.root)) {
    throw new HttpError(
      403,
      "outside_root",
      "This token is limited to another folder"
    )
  }
}

/** Stop a link: clear its pending table and abort every in-flight upload. */
async function stopCollect(
  bucket: R2Bucket,
  token: string,
  mark: (record: CollectRecord) => void
): Promise<CollectRecord | null | "conflict"> {
  const aborted: Array<[string, string]> = []
  const mutation = await mutateCollect<CollectRecord>(
    bucket,
    token,
    (record) => {
      for (const [id, entry] of Object.entries(record.pending))
        aborted.push([entry.staging, id])
      record.pending = {}
      mark(record)
      return { write: true, result: record }
    }
  )
  if (!mutation.ok) return mutation.reason === "missing" ? null : "conflict"
  const seen = new Set<string>()
  for (const [staging, id] of aborted) {
    if (seen.has(id)) continue
    seen.add(id)
    await abortCollectUpload(bucket, staging, id)
  }
  return mutation.result
}

export const collectApiRoutes = createRouter()

collectApiRoutes.get("/", async (c) => {
  const principal = c.get("principal")
  requireCollectAccess(principal)
  const origin = new URL(c.req.url).origin
  const root = principal.kind === "token" ? principal.root : null
  const items = []
  let cursor: string | undefined
  do {
    const listing = await c.env.BUCKET.list({
      prefix: R2_KEYS.collects,
      cursor,
    })
    for (const object of listing.objects) {
      const token = object.key
        .slice(R2_KEYS.collects.length)
        .replace(/\.json$/, "")
      if (!object.key.endsWith(".json") || !isCollectToken(token)) continue
      const loaded = await loadCollect(c.env.BUCKET, token)
      if (!loaded) continue
      if (root && !isWithinRoot(loaded.record.folder, root)) continue
      items.push(collectView(token, loaded.record, origin))
    }
    cursor = listing.truncated ? listing.cursor : undefined
  } while (cursor)
  items.sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0
  )
  return json(items)
})

collectApiRoutes.post("/", async (c) => {
  const principal = c.get("principal")
  requireCollectAccess(principal)
  requireWritable(principal)
  const body = await readJson(c.req.raw, 16 * 1024)
  if (!isRecord(body)) throw badRequest()
  const normalized = normalizeKey(
    typeof body.folder === "string" ? body.folder : ""
  )
  if (!normalized.ok) {
    if (normalized.problem === "internal")
      throw badRequest("不能在站点目录或内部目录上创建收集链接")
    throw badRequest()
  }
  const folder = normalized.key
  if (isForbiddenCollectFolder(folder))
    throw badRequest("不能在站点目录或内部目录上创建收集链接")
  assertWithinRoot(principal, folder)
  // Leave room for received names: folder + "/" + name + suffix must fit R2's 1024-byte keys.
  if (utf8Length(folder) > COLLECT_FOLDER_MAX_BYTES)
    throw badRequest("文件夹路径太长，请换一个层级更浅的文件夹")
  let hours = COLLECT_MAX_EXPIRY_HOURS
  if (body.expiresInHours !== undefined && body.expiresInHours !== null) {
    hours = Number(body.expiresInHours)
    if (
      !Number.isFinite(hours) ||
      hours <= 0 ||
      hours > COLLECT_MAX_EXPIRY_HOURS
    ) {
      throw badRequest(`有效期需在 0–${COLLECT_MAX_EXPIRY_HOURS} 小时之间`)
    }
  }
  if (!(await collectFolderExists(c.env.BUCKET, folder)))
    throw notFound("文件夹不存在")

  const now = Date.now()
  const token = newCollectToken()
  const record: CollectRecord = {
    kind: "collect",
    version: 1,
    folder,
    note: sanitizeCollectNote(body.note),
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + hours * 60 * 60 * 1000).toISOString(),
    disabledAt: null,
    limits: { ...DEFAULT_COLLECT_LIMITS },
    usage: { files: 0, bytes: 0 },
    pending: {},
  }
  // 128-bit random token, still written "only if absent": never overwrite a record.
  if (
    !(await saveCollectRecord(c.env.BUCKET, token, record, {
      etagDoesNotMatch: "*",
    }))
  ) {
    throw new HttpError(409, "conflict", "Conflict")
  }
  return json(collectView(token, record, new URL(c.req.url).origin, now), 201)
})

collectApiRoutes.patch("/", async (c) => {
  const principal = c.get("principal")
  requireCollectAccess(principal)
  requireWritable(principal)
  const token = tokenParam(c)
  await assertLinkWithinRoot(c, token)
  const body = await readJson(c.req.raw, 16 * 1024)
  if (!isRecord(body) || body.disabled !== true) throw badRequest()
  const stamp = new Date().toISOString()
  const result = await stopCollect(c.env.BUCKET, token, (record) => {
    if (!record.disabledAt) record.disabledAt = stamp
  })
  if (result === null) throw notFound()
  if (result === "conflict") throw new HttpError(503, "busy", "Busy, retry")
  return json(collectView(token, result, new URL(c.req.url).origin))
})

collectApiRoutes.delete("/", async (c) => {
  const principal = c.get("principal")
  requireCollectAccess(principal)
  requireWritable(principal)
  const token = tokenParam(c)
  await assertLinkWithinRoot(c, token)
  // Disable first (concurrent anonymous calls fail at once and in-flight uploads abort), then delete.
  const stamp = new Date().toISOString()
  const result = await stopCollect(c.env.BUCKET, token, (record) => {
    if (!record.disabledAt) record.disabledAt = stamp
  })
  if (result === "conflict") throw new HttpError(503, "busy", "Busy, retry")
  await c.env.BUCKET.delete(collectRecordKey(token))
  const staging = await c.env.BUCKET.list({
    prefix: collectStagingPrefix(token),
    limit: 1000,
  })
  if (staging.objects.length)
    await c.env.BUCKET.delete(staging.objects.map((object) => object.key))
  return noContent()
})

/* ------------------------------------------------------------------------------------------ */
/* /collect/{token} (anonymous; the token is the credential)                                   */

const ACTIONS: Record<string, "POST" | "PUT"> = {
  create: "POST",
  part: "PUT",
  complete: "POST",
  abort: "POST",
}

function methodNotAllowed(allow: string): Response {
  return new Response("Method Not Allowed", {
    status: 405,
    headers: { Allow: allow },
  })
}

async function limited(
  c: Context<AppEnv>,
  token: string,
  bucketName: "page" | "part"
): Promise<boolean> {
  const key = `collect-${bucketName}:${token}:${clientIp(c.req.raw)}`
  return !(await allowRequest(c.env.PUBLIC_LIMITER, key))
}

async function collectPage(c: Context<AppEnv>): Promise<Response> {
  const request = c.req.raw
  const head = request.method === "HEAD"
  const token = c.req.param("token") ?? ""
  const lang = pageLang(request)
  if (!isCollectToken(token))
    return renderCollectMessage("notFound", lang, head)
  if (await limited(c, token, "page"))
    return new Response("Too Many Requests", { status: 429 })
  const loaded = await loadCollect(c.env.BUCKET, token)
  if (!loaded) return renderCollectMessage("notFound", lang, head)
  const status = collectStatus(loaded.record)
  if (status !== "active") return renderCollectMessage(status, lang, head)
  return renderCollectPage(loaded.record, token, lang, { head })
}

async function collectAction(c: Context<AppEnv>): Promise<Response> {
  const request = c.req.raw
  const token = c.req.param("token") ?? ""
  const action = c.req.param("action") ?? ""
  if (
    !isCollectToken(token) ||
    !Object.prototype.hasOwnProperty.call(ACTIONS, action)
  ) {
    return collectError("not_found", 404)
  }
  if (request.method !== ACTIONS[action])
    return methodNotAllowed(ACTIONS[action]!)
  if (await limited(c, token, action === "part" ? "part" : "page"))
    return collectError("rate_limited", 429)
  switch (action) {
    case "create":
      return handleCollectCreate(c.env.BUCKET, token, request)
    case "part":
      return handleCollectPart(c.env.BUCKET, token, request)
    case "complete":
      return handleCollectComplete(c.env.BUCKET, token, request)
    default:
      return handleCollectAbort(c.env.BUCKET, token, request)
  }
}

/** Mounted at `/collect` WITHOUT the authenticate middleware (public, token is the credential). */
export const collectPublicRoutes = createRouter()
collectPublicRoutes.get("/:token", collectPage)
collectPublicRoutes.all("/:token", () => methodNotAllowed("GET, HEAD"))
collectPublicRoutes.all("/:token/:action", collectAction)
collectPublicRoutes.all("/:token/:action/*", () =>
  collectError("not_found", 404)
)
