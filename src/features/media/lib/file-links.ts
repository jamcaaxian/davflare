import { filesApi, getApiConfig } from "@/lib/api"

/**
 * Signed, read-only links to single files (`GET /api/file-link`, worker/core/auth/fileLinks.ts).
 * Embedded in the extension, native `<video>`/`<audio>`/PDF loads cannot send credentials; a link
 * lets them stream with Range instead of downloading the whole file first. A link lives 1–2 h, so
 * one is reused while it has at least 30 minutes left.
 */
const links = new Map<string, { url: string; expiresAt: number }>()
const REUSE_MS = 30 * 60_000

function cacheKey(key: string): string {
  return `${getApiConfig().baseUrl}\n${key}`
}

/** An absolute link for `key` that is still good for a while, or null. */
export function cachedFileLink(key: string): string | null {
  const id = cacheKey(key)
  const link = links.get(id)
  if (!link) return null
  if (link.expiresAt - Date.now() > REUSE_MS) return link.url
  links.delete(id)
  return null
}

/** A fresh (or reusable) absolute link for `key`; rejects when the instance has no links. */
export async function fileLink(
  key: string,
  signal?: AbortSignal
): Promise<string> {
  const cached = cachedFileLink(key)
  if (cached) return cached
  const id = cacheKey(key)
  const response = await filesApi.fileLink(key, signal)
  const url = `${getApiConfig().baseUrl}${response.url}`
  links.set(id, { url, expiresAt: Date.parse(response.expiresAt) })
  return url
}
