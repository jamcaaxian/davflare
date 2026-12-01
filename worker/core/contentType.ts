/**
 * Stored Content-Type values come from uploaders and may be unsafe to render on the drive origin.
 * Ported from legacy/functions/_contentType.ts.
 */

/** Browsers decode charset-less text/* as Windows-1252; add UTF-8 unless a charset is declared. */
export function withUtf8Charset(contentType: string): string {
  const ct = contentType || ""
  if (!/^text\//i.test(ct) || /charset=/i.test(ct)) return ct
  return `${ct}; charset=utf-8`
}

/** Raster images, audio/video and PDF render inline without running scripts. SVG/HTML/XML/JS do not qualify. */
export function isInlineSafeMedia(contentType: string): boolean {
  const type = (contentType || "").split(";")[0]!.trim().toLowerCase()
  if (type === "image/svg+xml") return false
  return (
    type.startsWith("image/") ||
    type.startsWith("video/") ||
    type.startsWith("audio/") ||
    type === "application/pdf"
  )
}

/**
 * Same-origin hardening for raw stored bytes: no sniffing, and a CSP sandbox for anything that is
 * not inline-safe media (an uploaded text/html or image/svg+xml renders in an opaque origin).
 * Media keeps no sandbox because Chrome refuses to render PDFs in sandboxed documents.
 */
export function applyStoredContentHardening(
  headers: Headers,
  contentType: string
): void {
  headers.set("X-Content-Type-Options", "nosniff")
  if (!isInlineSafeMedia(contentType))
    headers.set("Content-Security-Policy", "sandbox")
}

const EXTENSION_TYPES: Record<string, string> = {
  avif: "image/avif",
  bmp: "image/bmp",
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heif",
  ico: "image/x-icon",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  png: "image/png",
  svg: "image/svg+xml",
  tif: "image/tiff",
  tiff: "image/tiff",
  webp: "image/webp",
  dng: "image/x-adobe-dng",
  mp4: "video/mp4",
  m4v: "video/x-m4v",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
  "3gp": "video/3gpp",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  flac: "audio/flac",
  ogg: "audio/ogg",
  opus: "audio/opus",
  wav: "audio/wav",
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  html: "text/html",
  htm: "text/html",
  css: "text/css",
  js: "text/javascript",
  mjs: "text/javascript",
  xml: "application/xml",
  zip: "application/zip",
  epub: "application/epub+zip",
}

/** Best-effort MIME type from a file name's extension, or `undefined`. */
export function contentTypeFromName(name: string): string | undefined {
  const dot = name.lastIndexOf(".")
  if (dot < 0) return undefined
  return EXTENSION_TYPES[name.slice(dot + 1).toLowerCase()]
}
