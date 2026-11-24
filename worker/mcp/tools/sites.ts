/** Static sites and the image host: sites_list/config/delete, publish_site, image_*. */
import type { McpPublishSiteResult } from "@shared/api/mcp"
import { MCP_MAX_IMAGE_BYTES } from "@shared/api/mcp"
import { INTERNAL_ROOT, SITES_PREFIX } from "@shared/constants"
import { normalizeKey } from "@shared/paths"
import { isValidSiteSlug } from "@shared/sites/rules"
import { HttpError, notFound } from "../../core/http"
import { Storage } from "../../core/storage"
import {
  deleteImage,
  isImageId,
  listImages,
  sanitizeImageName,
  sitesHostOf,
  storeImage,
} from "../../services/images"
import {
  configureSite,
  deleteSite,
  listSites,
  publishFolderAsSiteDetailed,
} from "../../services/sites"
import { decodeContent } from "../bytes"
import {
  assertReadable,
  assertWritable,
  assertWritableKey,
  canList,
  tokenRoot,
  type ToolContext,
} from "../context"
import {
  has,
  jsonOutput,
  optionalBoolean,
  optionalString,
  str,
  takeString,
  ToolError,
  type ToolArgs,
  type ToolOutput,
} from "../result"

const siteKey = (slug: string) => `${SITES_PREFIX}${slug}`

/** `/api/sites` slug rule: trimmed, lower-cased, `[a-z0-9][a-z0-9-]{0,62}`, else "Bad slug". */
function siteSlug(raw: string): string {
  const slug = raw.trim().toLowerCase()
  if (!isValidSiteSlug(slug)) throw new HttpError(400, "bad_slug", "Bad slug")
  return slug
}

export async function sitesListTool(
  ctx: ToolContext,
  args: ToolArgs
): Promise<ToolOutput> {
  const listing = await listSites(ctx.env, {
    stats: optionalBoolean(args, "stats") !== false,
  })
  if (!tokenRoot(ctx)) return jsonOutput(listing)
  return jsonOutput({
    ...listing,
    sites: listing.sites.filter((site) => canList(ctx, siteKey(site.slug))),
  })
}

export async function sitesConfigTool(
  ctx: ToolContext,
  args: ToolArgs
): Promise<ToolOutput> {
  const rawSlug = str(args, "slug")
  const spa = optionalBoolean(args, "spa")
  if (!rawSlug) throw new ToolError("slug is required")
  if (spa === undefined) throw new ToolError("spa is required")
  assertWritable(ctx)
  const slug = siteSlug(rawSlug)
  assertWritableKey(ctx, siteKey(slug))
  return jsonOutput(await configureSite(ctx.env, slug, { spa }, ctx.host))
}

export async function sitesDeleteTool(
  ctx: ToolContext,
  args: ToolArgs
): Promise<ToolOutput> {
  const rawSlug = str(args, "slug")
  if (!rawSlug) throw new ToolError("slug is required")
  assertWritable(ctx)
  const slug = siteSlug(rawSlug)
  assertWritableKey(ctx, siteKey(slug))
  return jsonOutput(
    await deleteSite(ctx.env, slug, {
      purge: optionalBoolean(args, "purge") === true,
    })
  )
}

export async function publishSiteTool(
  ctx: ToolContext,
  args: ToolArgs
): Promise<ToolOutput> {
  if (!ctx.flags.sites)
    throw new ToolError(
      "Sites feature is off (404). Enable the Sites switch to publish."
    )
  const slug = str(args, "slug").trim().toLowerCase()
  if (!slug) throw new ToolError("slug is required")
  if (!isValidSiteSlug(slug))
    throw new ToolError("slug must match [a-z0-9][a-z0-9-]{0,62}")
  const source = str(args, "source")
    .trim()
    .replace(/^\/+/, "")
    .replace(/\/+$/, "")
  if (!source) throw new ToolError("source is required")
  if (source.includes("..") || source.startsWith(INTERNAL_ROOT))
    throw new ToolError("source is not a usable folder key")
  const sourceKey = normalizeKey(source)
  if (!sourceKey.ok) throw new ToolError("source is not a usable folder key")

  assertWritable(ctx)
  assertWritableKey(ctx, siteKey(slug))
  const missing = `source folder not found: ${source}`
  assertReadable(ctx, sourceKey.key, missing)
  if ((await new Storage(ctx.env.BUCKET).stat(sourceKey.key))?.kind !== "dir")
    throw notFound(missing)

  const { response, files } = await publishFolderAsSiteDetailed(ctx.env, {
    slug,
    source: sourceKey.key,
  })
  const body: McpPublishSiteResult = {
    slug: response.slug,
    source: response.source,
    copied: response.copied,
    files,
    sitesHost: response.sitesHost,
  }
  return jsonOutput(body)
}

/* ------------------------------------------------------------------------------------------ */
/* Image host                                                                                  */

/** The switch first (legacy text), then the token: image host objects live outside any folder. */
function imageAccess(
  ctx: ToolContext,
  action: "list" | "upload" | "delete"
): void {
  if (!ctx.flags.imageHost) {
    throw new ToolError(
      `Image Host feature is off (404). Enable the Image Host switch to ${action} images.`
    )
  }
  if (tokenRoot(ctx))
    throw new HttpError(
      403,
      "outside_root",
      "This token is limited to a folder"
    )
  if (action !== "list") assertWritable(ctx)
}

export async function imageListTool(ctx: ToolContext): Promise<ToolOutput> {
  imageAccess(ctx, "list")
  const sitesHost = sitesHostOf(ctx.env)
  return jsonOutput({
    sitesHost,
    images: await listImages(ctx.env.BUCKET, sitesHost),
  })
}

export async function imageUploadTool(
  ctx: ToolContext,
  args: ToolArgs
): Promise<ToolOutput> {
  imageAccess(ctx, "upload")
  const name = str(args, "name")
  if (!name) throw new ToolError("name is required")
  if (!has(args, "content")) throw new ToolError("content is required")
  const decoded = decodeContent(
    takeString(args, "content"),
    optionalString(args, "encoding"),
    "base64"
  )
  if (!decoded.ok) throw new ToolError(decoded.error)
  if (decoded.bytes.byteLength > MCP_MAX_IMAGE_BYTES)
    throw new ToolError("Image larger than 20 MB (image host cap).")
  const { bytes } = decoded
  const image = await storeImage(
    ctx.env.BUCKET,
    {
      bytes: bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength
      ) as ArrayBuffer,
      filename: sanitizeImageName(name),
      declaredType: (optionalString(args, "contentType") ?? "")
        .split(";")[0]!
        .trim(),
    },
    sitesHostOf(ctx.env)
  )
  return jsonOutput(image)
}

export async function imageDeleteTool(
  ctx: ToolContext,
  args: ToolArgs
): Promise<ToolOutput> {
  imageAccess(ctx, "delete")
  const id = str(args, "id").trim()
  if (!id) throw new ToolError("id is required")
  if (!isImageId(id)) throw new HttpError(400, "bad_request", "Bad id")
  if (!(await deleteImage(ctx.env, id))) throw notFound("Not Found")
  return jsonOutput({ id, deleted: true })
}
