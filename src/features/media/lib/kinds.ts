import { mediaKindOf, type MediaKind } from "@shared/api/photos"
import { extension } from "@shared/paths"

import { fileKind } from "@/lib/file-kind"

/** How the lightbox shows a file. */
export type PreviewKind =
  "image" | "video" | "audio" | "pdf" | "markdown" | "text" | "other"

interface Describable {
  name: string
  isDir?: boolean
  contentType?: string | null
}

const MARKDOWN = new Set(["md", "markdown", "mdx"])
/** Camera RAW: listed as photos, but no browser can decode them. */
const RAW = new Set(["dng", "cr2", "cr3", "nef", "arw", "orf", "rw2", "raf"])
const HEIC = new Set(["heic", "heif"])
const TEXTUAL_TYPES =
  /^(text\/|application\/(json|xml|javascript|x-sh|x-yaml|toml|sql))/

/**
 * Photo or video. A known non-media extension wins over a media content type: browsers label
 * TypeScript sources `video/mp2t` (MPEG transport streams share the `.ts` extension).
 */
export function mediaKind(item: Describable): MediaKind | null {
  if (item.isDir) return null
  const kind = mediaKindOf(item.name, item.contentType)
  if (!kind) return null
  const byName = fileKind({ name: item.name })
  return byName === "other" || byName === "image" || byName === "video"
    ? kind
    : null
}

export function previewKind(item: Describable): PreviewKind {
  if (item.isDir) return "other"
  const ext = extension(item.name)
  if (MARKDOWN.has(ext)) return "markdown"
  const media = mediaKind(item)
  if (media === "image") return RAW.has(ext) ? "other" : "image"
  if (media === "video") return "video"
  if (ext === "svg") return "image"
  switch (fileKind(item)) {
    case "audio":
      return "audio"
    case "pdf":
      return "pdf"
    case "text":
    case "code":
      return "text"
    default:
      break
  }
  const type = (item.contentType ?? "").split(";")[0]!.trim().toLowerCase()
  return TEXTUAL_TYPES.test(type) ? "text" : "other"
}

export function isHeic(item: Describable): boolean {
  if (HEIC.has(extension(item.name))) return true
  const type = (item.contentType ?? "").toLowerCase()
  return type.startsWith("image/heic") || type.startsWith("image/heif")
}

export function isRaw(item: Describable): boolean {
  return RAW.has(extension(item.name))
}

/** Safari decodes HEIC natively; everyone else needs a WASM converter. */
export function browserDecodesHeic(): boolean {
  if (typeof navigator === "undefined") return false
  const ua = navigator.userAgent
  return (
    /Safari\//.test(ua) && !/(Chrome|Chromium|CriOS|Edg|OPR|Android)\//.test(ua)
  )
}

/** Files we can build a v2 thumbnail for (decode a frame of). */
export function isThumbnailable(item: Describable): boolean {
  const kind = mediaKind(item)
  if (kind === "video") return true
  if (kind !== "image") return false
  return !isRaw(item)
}

/** The original can be shown in an `<img>` as-is. */
export function originalDisplayable(item: Describable): boolean {
  if (previewKind(item) !== "image") return false
  return !isHeic(item) || browserDecodesHeic()
}
