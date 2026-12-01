import { extension } from "@shared/paths"

export type FileKind =
  | "folder"
  | "image"
  | "video"
  | "audio"
  | "pdf"
  | "doc"
  | "sheet"
  | "slides"
  | "archive"
  | "code"
  | "text"
  | "font"
  | "other"

const BY_EXTENSION: Record<string, FileKind> = {}

function assign(kind: FileKind, extensions: string) {
  for (const ext of extensions.split(" ")) BY_EXTENSION[ext] = kind
}

assign(
  "image",
  "jpg jpeg png gif webp avif heic heif bmp tif tiff svg ico jxl dng raw cr2 cr3 nef arw orf rw2 raf psd"
)
assign("video", "mp4 m4v mov webm mkv avi wmv flv 3gp mts m2ts ogv")
assign("audio", "mp3 m4a aac flac wav ogg oga opus wma aiff alac")
assign("pdf", "pdf")
assign("doc", "doc docx odt rtf pages epub mobi")
assign("sheet", "xls xlsx ods csv tsv numbers")
assign("slides", "ppt pptx odp key")
assign("archive", "zip rar 7z tar gz tgz bz2 xz zst dmg iso apk ipa deb rpm")
assign(
  "code",
  "js mjs cjs ts tsx jsx json jsonc html htm css scss less vue svelte py rb go rs java kt swift c cc cpp h hpp cs php sh bash zsh fish ps1 sql yaml yml toml ini xml graphql lua dart r pl ex exs"
)
assign("text", "txt md markdown log rst nfo srt vtt ass org tex")
assign("font", "ttf otf woff woff2 eot")

/** Classify by extension first (content types from WebDAV clients are often generic). */
export function fileKind(item: {
  name: string
  isDir?: boolean
  contentType?: string | null
}): FileKind {
  if (item.isDir) return "folder"
  const byExt = BY_EXTENSION[extension(item.name)]
  if (byExt) return byExt
  const type = (item.contentType ?? "").split(";")[0].trim().toLowerCase()
  if (type.startsWith("image/")) return "image"
  if (type.startsWith("video/")) return "video"
  if (type.startsWith("audio/")) return "audio"
  if (type === "application/pdf") return "pdf"
  if (type.startsWith("text/")) return "text"
  if (type.includes("zip") || type.includes("compressed")) return "archive"
  if (type.startsWith("font/")) return "font"
  return "other"
}

/** Media the browser can show as a picture or a playable video. */
export function isVisualMedia(kind: FileKind): boolean {
  return kind === "image" || kind === "video"
}
