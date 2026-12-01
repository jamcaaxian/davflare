import {
  HOSTED_IMAGE_TYPES,
  IMAGE_MAX_BYTES,
  type HostedImage,
} from "@shared/api"

export type SnippetKind = "url" | "markdown" | "html"

const escapeAttr = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
const escapeAlt = (value: string) => value.replace(/[[\]\\]/g, "\\$&")

/** The three things people paste: bare URL, Markdown and an `<img>` tag; `null` without a public URL. */
export function imageSnippet(
  image: Pick<HostedImage, "url" | "name">,
  kind: SnippetKind
): string | null {
  if (!image.url) return null
  switch (kind) {
    case "url":
      return image.url
    case "markdown":
      return `![${escapeAlt(image.name)}](${image.url})`
    case "html":
      return `<img src="${escapeAttr(image.url)}" alt="${escapeAttr(image.name)}">`
  }
}

export type UploadCheck = "ok" | "type" | "size" | "empty"

/** Same limits as the server, checked up front so a rejected file never starts uploading. */
export function checkImageFile(file: Pick<File, "type" | "size">): UploadCheck {
  if (!(HOSTED_IMAGE_TYPES as readonly string[]).includes(file.type))
    return "type"
  if (file.size === 0) return "empty"
  if (file.size > IMAGE_MAX_BYTES) return "size"
  return "ok"
}
