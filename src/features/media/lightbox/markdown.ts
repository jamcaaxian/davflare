import MarkdownIt from "markdown-it"

/**
 * Markdown → HTML that is safe to put on the drive's origin. Two layers:
 *   1. markdown-it with `html: false` (raw HTML in the source is escaped, never parsed) and its
 *      link validator (no javascript:/vbscript:/file:, data: only for raster images);
 *   2. an allowlist pass over the produced DOM: unknown elements are unwrapped, every attribute
 *      that is not explicitly allowed is dropped, URLs are re-checked and relative ones resolved
 *      against the file's folder (`resolve`).
 */
export interface MarkdownOptions {
  /** Maps a relative link/image path to a URL (e.g. the drive file next to the document). */
  resolve?: (path: string) => string
}

const ALLOWED_TAGS = new Set([
  "a",
  "p",
  "br",
  "hr",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "strong",
  "em",
  "del",
  "s",
  "code",
  "pre",
  "blockquote",
  "ul",
  "ol",
  "li",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "img",
  "sup",
  "sub",
])
/** Dropped together with their content. */
const DROP_TAGS = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "template",
  "svg",
  "math",
  "form",
  "input",
  "textarea",
  "button",
  "select",
  "link",
  "meta",
  "base",
])

const ALLOWED_ATTRIBUTES: Record<string, readonly string[]> = {
  a: ["href", "title"],
  img: ["src", "alt", "title"],
  ol: ["start"],
  code: ["class"],
  th: ["style"],
  td: ["style"],
}

const SAFE_LINK = /^(https?:|mailto:|#)/i
const SAFE_IMAGE = /^(https?:|data:image\/(png|gif|jpeg|webp);)/i
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i

function createParser() {
  return new MarkdownIt({
    html: false,
    linkify: true,
    typographer: true,
    breaks: false,
  })
}

let parser: ReturnType<typeof createParser> | null = null

function markdown() {
  parser ??= createParser()
  return parser
}

function cleanUrl(
  raw: string,
  kind: "link" | "image",
  resolve?: (path: string) => string
): string | null {
  // Browsers ignore control characters and whitespace inside schemes ("java\tscript:").
  // eslint-disable-next-line no-control-regex
  const value = raw.replace(/[\u0000- \u007f]+/g, "")
  if (!value) return null
  if (kind === "link" ? SAFE_LINK.test(value) : SAFE_IMAGE.test(value))
    return raw.trim()
  if (HAS_SCHEME.test(value) || value.startsWith("//")) return null
  if (kind === "link" && value.startsWith("#")) return value
  return resolve ? resolve(raw.trim()) : raw.trim()
}

/** Allowlist sanitizer for HTML produced by markdown-it (works on any HTML string). */
export function sanitizeHtml(
  html: string,
  options: MarkdownOptions = {}
): string {
  const doc = document.implementation.createHTMLDocument("")
  const root = doc.createElement("div")
  root.innerHTML = html

  const walk = (parent: Element) => {
    for (const node of [...parent.childNodes]) {
      if (node.nodeType === Node.COMMENT_NODE) {
        node.remove()
        continue
      }
      if (node.nodeType !== Node.ELEMENT_NODE) continue
      const element = node as Element
      const tag = element.tagName.toLowerCase()
      if (DROP_TAGS.has(tag)) {
        element.remove()
        continue
      }
      walk(element)
      if (!ALLOWED_TAGS.has(tag)) {
        element.replaceWith(...element.childNodes)
        continue
      }
      const allowed = ALLOWED_ATTRIBUTES[tag] ?? []
      for (const attribute of [...element.attributes]) {
        const name = attribute.name.toLowerCase()
        if (!allowed.includes(name)) element.removeAttribute(attribute.name)
      }
      if (tag === "a") {
        const href = element.getAttribute("href")
        const safe =
          href === null ? null : cleanUrl(href, "link", options.resolve)
        if (safe === null) element.removeAttribute("href")
        else {
          element.setAttribute("href", safe)
          if (!safe.startsWith("#")) {
            element.setAttribute("target", "_blank")
            element.setAttribute("rel", "noopener noreferrer nofollow")
          }
        }
      }
      if (tag === "img") {
        const src = element.getAttribute("src")
        const safe =
          src === null ? null : cleanUrl(src, "image", options.resolve)
        if (safe === null) element.remove()
        else {
          element.setAttribute("src", safe)
          element.setAttribute("loading", "lazy")
          element.setAttribute("referrerpolicy", "no-referrer")
        }
      }
      if (tag === "code") {
        const cls = element.getAttribute("class")
        if (cls !== null && !/^language-[\w+-]+$/.test(cls))
          element.removeAttribute("class")
      }
      if (tag === "th" || tag === "td") {
        const style = element.getAttribute("style")
        if (
          style !== null &&
          !/^text-align:(left|right|center)$/.test(style.replace(/\s|;$/g, ""))
        )
          element.removeAttribute("style")
      }
      if (tag === "ol") {
        const start = element.getAttribute("start")
        if (start !== null && !/^\d{1,6}$/.test(start))
          element.removeAttribute("start")
      }
    }
  }
  walk(root)
  return root.innerHTML
}

export function renderMarkdown(
  source: string,
  options: MarkdownOptions = {}
): string {
  return sanitizeHtml(markdown().render(source), options)
}
