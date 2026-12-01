/**
 * The previous UI used hash routes (`#/a/b/`, `#/trash`, …) and `?p=folder` share links.
 * Map them onto real paths before the router reads the URL, so old bookmarks keep working.
 */

const LEGACY_PAGES: Record<string, string> = {
  trash: "/trash",
  shares: "/shares",
  sites: "/sites",
  images: "/images",
  settings: "/settings",
  setup: "/setup",
  mcp: "/playground",
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

function folderPath(rawPath: string, decode: boolean): string {
  const segments = rawPath
    .split("/")
    .filter(Boolean)
    .map((segment) =>
      encodeURIComponent(decode ? safeDecode(segment) : segment)
    )
  return segments.length ? `/files/${segments.join("/")}` : "/files"
}

function hashIsEmpty(hash: string): boolean {
  return !hash || hash === "#" || hash === "#/"
}

/** Returns the new path (+ remaining query) or `null` when the URL is already current. */
export function legacyRedirectTarget(location: {
  pathname: string
  search: string
  hash: string
}): string | null {
  if (location.pathname !== "/" && location.pathname !== "") return null
  const params = new URLSearchParams(location.search)
  const queryPath = params.get("p")
  params.delete("p")
  const rest = params.toString()
  const withQuery = (path: string) => (rest ? `${path}?${rest}` : path)

  if (!hashIsEmpty(location.hash) && location.hash.startsWith("#/")) {
    const raw = location.hash.slice(2)
    const page = LEGACY_PAGES[raw]
    return withQuery(page ?? folderPath(raw, true))
  }
  if (queryPath)
    return withQuery(folderPath(queryPath.replace(/^\/+/, ""), false))
  return null
}

export function applyLegacyRedirect() {
  if (typeof window === "undefined") return
  const target = legacyRedirectTarget(window.location)
  if (target) window.history.replaceState(null, "", target)
}
