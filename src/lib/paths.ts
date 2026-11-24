import { INTERNAL_PREFIX } from "@shared/constants"
import { unquoteEtag, type ThumbSize } from "@shared/api"
import { encodeKeyForUrl } from "@shared/paths"

import { getApiConfig } from "@/lib/api/client"

export * from "@shared/paths"

/**
 * Raw file URL for native `<img>`, `<video>`, `<audio>`, `<iframe>` and downloads.
 * Web mode authenticates with the session cookie; embed mode must fetch → blob instead
 * (see `getApiConfig().mode`).
 */
export function fileUrl(key: string): string {
  return `${getApiConfig().baseUrl}/webdav/${encodeKeyForUrl(key)}`
}

/**
 * The origin users see as "this Davflare" (shown URLs, shared links, WebDAV/MCP endpoints). Embedded in
 * the extension the page itself lives on `chrome-extension://…`, so the configured instance wins.
 */
export function appOrigin(): string {
  const { mode, baseUrl } = getApiConfig()
  return mode === "embed" && baseUrl ? baseUrl : window.location.origin
}

/** Forces `Content-Disposition: attachment` (Range-capable). */
export function downloadUrl(key: string): string {
  return `${getApiConfig().baseUrl}/api/download?path=${encodeURIComponent(key)}`
}

/** v2 thumbnail (ETag-addressed, private + immutable). `etag` may be quoted. */
export function thumbUrl(etag: string, size: ThumbSize): string {
  return `${getApiConfig().baseUrl}/api/thumbs/${encodeURIComponent(unquoteEtag(etag))}/${size}`
}

/** Legacy 144 px PNG thumbnail (public, content-addressed). */
export function legacyThumbUrl(digest: string): string {
  return `${getApiConfig().baseUrl}/webdav/${encodeKeyForUrl(`${INTERNAL_PREFIX}thumbnails/${digest}.png`)}`
}

export interface FolderCrumb {
  /** Folder key ("" = root). */
  key: string
  name: string
}

/** `"a/b/c"` → `[{key:"",…root}, {key:"a"}, {key:"a/b"}, {key:"a/b/c"}]` (root name supplied by caller). */
export function folderCrumbs(folder: string, rootName: string): FolderCrumb[] {
  const parts = folder.split("/").filter(Boolean)
  const crumbs: FolderCrumb[] = [{ key: "", name: rootName }]
  for (let i = 0; i < parts.length; i++) {
    crumbs.push({ key: parts.slice(0, i + 1).join("/"), name: parts[i] })
  }
  return crumbs
}
