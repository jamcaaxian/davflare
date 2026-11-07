/**
 * Worker-side path helpers: the canonical key rules from shared/paths.ts plus URL ↔ key mapping
 * for surfaces that carry keys in the URL path (WebDAV, thumbnails).
 */
export * from "@shared/paths"

/** Decode one URL path segment; malformed escapes are kept literally (legacy davUtil behaviour). */
export function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

/**
 * Turn the part of a URL pathname after a mount point into a raw key.
 * `/webdav/a%20b/c.txt` with mount `/webdav` → `{ key: "a b/c.txt", trailingSlash: false }`.
 * Returns `null` when the pathname is not under the mount point. `..`/`.` segments are not
 * resolved here; callers validate the key with `normalizeKey`.
 */
export function keyFromUrlPath(
  pathname: string,
  mount: string
): { key: string; trailingSlash: boolean } | null {
  if (pathname !== mount && !pathname.startsWith(`${mount}/`)) return null
  const rest = pathname.slice(mount.length).replace(/^\/+/, "")
  const trailingSlash = rest.endsWith("/")
  const key = rest
    .split("/")
    .filter((segment) => segment !== "")
    .map(decodePathSegment)
    .join("/")
  return { key, trailingSlash }
}
