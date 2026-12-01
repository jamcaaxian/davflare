/**
 * Image host `/api/images` (owner or token scope "api"; 404 while the `imageHost` flag is off).
 * Contract: shared/api/images.ts (legacy/functions/api/images.ts). Public bytes are served on
 * SITES_HOST by `serveImageHost` (worker/services/images), called from the sites dispatcher.
 */
import type { Context } from "hono"
import { IMAGE_MAX_BYTES } from "@shared/api/images"
import type { Principal } from "../core/auth"
import { requireScope, requireWritable } from "../core/auth"
import { featureDisabled, HttpError, json, unauthorized } from "../core/http"
import type { AppEnv } from "../hono"
import { createRouter } from "../hono"
import {
  deleteImage,
  isImageId,
  listImages,
  sanitizeImageName,
  serveImageForOwner,
  sitesHostOf,
  storeImage,
} from "../services/images"

/** Legacy: every unauthorised call is a plain 401; image host objects live outside any folder. */
function requireImageAccess(principal: Principal): void {
  if (principal.kind === "public") throw unauthorized()
  requireScope(principal, "api")
  if (principal.kind === "token" && principal.root) {
    throw new HttpError(
      403,
      "outside_root",
      "This token is limited to a folder"
    )
  }
}

function imageHostEnabled(c: Context<AppEnv>): boolean {
  return c.get("flags").imageHost
}

export const imagesRoutes = createRouter()

imagesRoutes.get("/", async (c) => {
  requireImageAccess(c.get("principal"))
  if (!imageHostEnabled(c)) return featureDisabled()
  const sitesHost = sitesHostOf(c.env)
  return json({ sitesHost, images: await listImages(c.env.BUCKET, sitesHost) })
})

imagesRoutes.post("/", async (c) => {
  const principal = c.get("principal")
  requireImageAccess(principal)
  requireWritable(principal)
  if (!imageHostEnabled(c)) return featureDisabled()

  const request = c.req.raw
  const declaredLength = Number(request.headers.get("Content-Length") ?? "")
  // A multipart envelope adds a little; anything far beyond the limit is refused unread.
  if (
    Number.isFinite(declaredLength) &&
    declaredLength > IMAGE_MAX_BYTES + 64 * 1024
  ) {
    throw new HttpError(413, "payload_too_large", "图片超过 20MB 上限")
  }
  const contentTypeHeader = request.headers.get("Content-Type") || ""
  let filename = sanitizeImageName(request.headers.get("X-File-Name") || "")
  let declaredType = contentTypeHeader.split(";")[0]!.trim()
  let bytes: ArrayBuffer
  if (contentTypeHeader.toLowerCase().includes("multipart/form-data")) {
    const form = await request.formData()
    const file = form.get("file")
    if (!(file instanceof File))
      throw new HttpError(400, "bad_request", "缺少 file 字段")
    filename = sanitizeImageName(file.name) || filename
    declaredType = file.type || declaredType
    bytes = await file.arrayBuffer()
  } else {
    bytes = await request.arrayBuffer()
  }
  const image = await storeImage(
    c.env.BUCKET,
    { bytes, filename, declaredType },
    sitesHostOf(c.env)
  )
  return json(image, 201)
})

imagesRoutes.delete("/", async (c) => {
  const principal = c.get("principal")
  requireImageAccess(principal)
  requireWritable(principal)
  if (!imageHostEnabled(c)) return featureDisabled()
  const id = (new URL(c.req.url).searchParams.get("id") || "").trim()
  if (!isImageId(id)) throw new HttpError(400, "bad_request", "Bad id")
  if (!(await deleteImage(c.env, id)))
    throw new HttpError(404, "not_found", "Not Found")
  return json({ id, deleted: true })
})

imagesRoutes.get("/:id/raw", async (c) => {
  requireImageAccess(c.get("principal"))
  if (!imageHostEnabled(c)) return featureDisabled()
  const id = c.req.param("id")
  if (!isImageId(id)) throw new HttpError(400, "bad_request", "Bad id")
  return serveImageForOwner(c.req.raw, c.env, id)
})
