/**
 * Publishing rules shared by the Worker (enforcement) and the web app (partitioning, previews).
 * Limits are per publish request; the legacy error messages (`album image limit exceeded: …`)
 * are part of the contract.
 */
import type { ManifestSiteKind, SiteLang } from "../api/sites"

export const SITE_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/

export function isValidSiteSlug(slug: string): boolean {
  return SITE_SLUG_RE.test(slug)
}

/** A slug suggestion from a folder or title (`"My Photos 2024"` → `"my-photos-2024"`). */
export function suggestSiteSlug(name: string): string {
  const ascii = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63)
    .replace(/-+$/g, "")
  return ascii && isValidSiteSlug(ascii) ? ascii : ""
}

export const SITE_PASSWORD_MAX_LEN = 128
export const SITE_NAV_MAX_LINKS = 1000
/** Batched publishes (dir/docs): items per copy/put request. */
export const SITE_PUBLISH_BATCH_MAX = 60
export const SITE_DOCS_PAGE_MAX_BYTES = 10 * 1024 * 1024
export const DOCS_ASSET_DIR = "assets"

const MiB = 1024 * 1024
const GiB = 1024 * MiB

export interface KindLimits {
  files: number
  bytes: number
}

/**
 * Per-kind limits. Album/downloads/bookshelf are higher than legacy (copies are streamed now and
 * albums publish web renditions instead of originals); dir/docs/podcast keep the legacy values.
 */
export const SITE_LIMITS: Record<ManifestSiteKind, KindLimits> = {
  album: { files: 500, bytes: 1 * GiB },
  dir: { files: 500, bytes: 2 * GiB },
  docs: { files: 200, bytes: 100 * MiB },
  podcast: { files: 200, bytes: 2 * GiB },
  downloads: { files: 100, bytes: 2 * GiB },
  bookshelf: { files: 200, bytes: 2 * GiB },
}

export function siteLang(raw: unknown): SiteLang {
  return raw === "zh" ? "zh" : "en"
}

/* ---------------------------------------------------------------------------------------------- */
/* File classification                                                                            */

function baseName(name: string): string {
  return name.replace(/\\/g, "/").split("/").filter(Boolean).pop() ?? ""
}

/** Lower-case extension of the last segment, without the dot; "" for none / dotfiles. */
export function siteExtension(name: string): string {
  const base = baseName(name)
  const dot = base.lastIndexOf(".")
  if (dot <= 0 || dot === base.length - 1) return ""
  return base.slice(dot + 1).toLowerCase()
}

const RASTER = new Set(["jpg", "jpeg", "png", "gif", "webp", "avif"])
/** Photos that browsers cannot show directly; publishable only through a web rendition. */
const RENDITION_ONLY = new Set(["heic", "heif"])
const AUDIO = new Set([
  "mp3",
  "m4a",
  "aac",
  "ogg",
  "oga",
  "opus",
  "wav",
  "flac",
])
const VIDEO = new Set(["mp4", "m4v", "webm", "mov", "mkv"])
const BOOKS = new Set(["pdf", "epub"])
const MARKDOWN = new Set(["md", "markdown"])

export function isRasterName(name: string): boolean {
  return RASTER.has(siteExtension(name))
}

/** Album candidates: browser rasters plus HEIC/HEIF (published when a rendition exists). */
export function isAlbumCandidate(name: string): boolean {
  const ext = siteExtension(name)
  return RASTER.has(ext) || RENDITION_ONLY.has(ext)
}

export function isRenditionOnlyName(name: string): boolean {
  return RENDITION_ONLY.has(siteExtension(name))
}

export function isMediaName(name: string): boolean {
  const ext = siteExtension(name)
  return AUDIO.has(ext) || VIDEO.has(ext)
}

export function isAudioName(name: string): boolean {
  return AUDIO.has(siteExtension(name))
}

export function isBookName(name: string): boolean {
  const base = baseName(name)
  return !base.startsWith(".") && BOOKS.has(siteExtension(base))
}

export function isMarkdownName(name: string): boolean {
  return MARKDOWN.has(siteExtension(name))
}

export function isReadmeName(name: string): boolean {
  return /^readme\.(md|markdown)$/i.test(baseName(name).trim())
}

/** Downloads: any visible top-level file except a README (used as release notes). */
export function isDownloadsAssetName(name: string): boolean {
  const base = baseName(name).trim()
  if (!base || base.startsWith(".") || base.includes("..")) return false
  return !isReadmeName(base)
}

const MIME: Record<string, string> = {
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  ico: "image/x-icon",
  txt: "text/plain; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  xml: "application/xml; charset=utf-8",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  wav: "audio/wav",
  flac: "audio/flac",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mkv: "video/x-matroska",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  pdf: "application/pdf",
  epub: "application/epub+zip",
  wasm: "application/wasm",
  map: "application/json",
  webmanifest: "application/manifest+json",
  zip: "application/zip",
  "7z": "application/x-7z-compressed",
  rar: "application/vnd.rar",
  tar: "application/x-tar",
  gz: "application/gzip",
  tgz: "application/gzip",
  bz2: "application/x-bzip2",
  xz: "application/x-xz",
  exe: "application/vnd.microsoft.portable-executable",
  msi: "application/x-msi",
  msix: "application/msix",
  dmg: "application/x-apple-diskimage",
  deb: "application/vnd.debian.binary-package",
  rpm: "application/x-rpm",
  apk: "application/vnd.android.package-archive",
  jar: "application/java-archive",
  flatpak: "application/vnd.flatpak",
}

/** Content-Type served on the sites host, by extension only (never trust stored types there). */
export function siteMimeType(name: string): string {
  return MIME[siteExtension(name)] ?? "application/octet-stream"
}

/** Extensions a browser may execute when opened directly (served as attachments on generated sites). */
const ACTIVE = new Set([
  "html",
  "htm",
  "xhtml",
  "xht",
  "shtml",
  "svg",
  "svgz",
  "xml",
  "xsl",
  "xslt",
  "js",
  "mjs",
])

export function isActiveSiteFile(rel: string): boolean {
  return ACTIVE.has(siteExtension(rel))
}

/** `1536` → `1.5 KB` (1024-based, like the drive). */
export function formatSiteBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B"
  const units = ["B", "KB", "MB", "GB", "TB"]
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  const text =
    unit === 0 ? String(Math.round(value)) : value.toFixed(value >= 100 ? 0 : 1)
  return `${text} ${units[unit]}`
}

/** Public URL of a site (`https://<SITES_HOST>/<slug>/`), or of a custom domain. */
export function siteUrl(
  sitesHost: string | null | undefined,
  slug: string
): string | null {
  const host = (sitesHost ?? "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
  return host && slug ? `https://${host}/${slug}/` : null
}

export function siteHostnameUrl(
  hostname: string | null | undefined
): string | null {
  const host = (hostname ?? "").trim()
  return host ? `https://${host}/` : null
}
