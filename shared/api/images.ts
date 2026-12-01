/**
 * Image host — `/api/images` (legacy contract: legacy/functions/api/images.ts, _images.ts).
 * Every endpoint 404s ("Not Found") while the `imageHost` feature flag is off.
 *
 *   GET    /api/images              → ImagesListResponse (newest first)
 *   POST   /api/images              raw body + `X-File-Name` (percent-encoding accepted) or
 *                                   multipart field `file` → 201 HostedImage
 *          400 "缺少 file 字段" | "空文件" | "仅支持图片文件"; 413 "图片超过 20MB 上限"
 *   DELETE /api/images?id=          → { id, deleted: true } | 400 "Bad id" | 404
 *   GET    /api/images/{id}/raw     v2: the bytes for the owner's gallery (works without SITES_HOST)
 *   Auth: owner (session/Basic) or a token with scope "api"; otherwise 401 "Unauthorized".
 *
 * Public bytes: `GET|HEAD https://<SITES_HOST>/i/{id}` (no auth; SVG as attachment + nosniff;
 * cached at the edge).
 */

export interface HostedImage {
  /** 32 lower-case hex characters (unguessable, not the file name). */
  id: string
  name: string
  size: number
  uploaded: string
  contentType: string
  /** Public URL, or null until SITES_HOST is configured. */
  url: string | null
  /** `![](url)`, or "" without a URL. */
  markdown: string
}

export interface ImagesListResponse {
  sitesHost: string | null
  images: HostedImage[]
}

export type UploadImageResponse = HostedImage

export interface DeleteImageResponse {
  id: string
  deleted: true
}

export const IMAGE_MAX_BYTES = 20 * 1024 * 1024

/** MIME types the image host accepts. */
export const HOSTED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/svg+xml",
  "image/avif",
  "image/bmp",
  "image/x-icon",
  "image/vnd.microsoft.icon",
] as const
