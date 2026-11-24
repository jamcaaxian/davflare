/**
 * Docs sites: Markdown is rendered in the browser (markdown-it with raw HTML off and its default
 * dangerous-link filter), the Worker only stores the pages (`docs` phases in shared/api/sites.ts).
 *
 * Flow: read the notes → parse once (collecting titles and image references) → find the referenced
 * raster images in the drive, inside the published folder only → the server allocates page and
 * asset names → render every page from the same tokens with those names.
 */
import type MarkdownIt from "markdown-it"
import type { StateInline, Token } from "markdown-it"
import type { ListItem } from "@shared/api"
import {
  renderDocsIndex,
  renderDocsPage,
  type DocsNavItem,
} from "@shared/sites/docs"
import { isMarkdownName, isRasterName, SITE_LIMITS } from "@shared/sites/rules"
import type { SiteLang } from "@shared/api"

import { shortenName } from "./names"

export type DocsMarkdown = InstanceType<typeof MarkdownIt>

export type ImageRefKind = "md" | "wiki"

export interface ParsedDoc {
  key: string
  name: string
  size: number
  dir: string
  title: string
  tokens: Token[]
  refs: { kind: ImageRefKind; target: string }[]
}

/** Resolved targets handed to the renderer through markdown-it's `env`. */
type RenderEnv = {
  docKey: string
  docDir: string
  images: Map<string, string>
  pages: Map<string, string>
  wikiTargets: Map<string, string>
}

const attr = (token: Token, name: string): string =>
  String(token.attrGet(name) ?? "")

export function dirOfKey(key: string): string {
  const index = key.lastIndexOf("/")
  return index < 0 ? "" : key.slice(0, index)
}

function stemOf(name: string): string {
  return name.replace(/\.(md|markdown)$/i, "")
}

export function refId(
  kind: ImageRefKind,
  docDir: string,
  target: string
): string {
  return `${kind}\u0000${docDir}\u0000${target}`
}

/** Links with a scheme (`http:`, `data:`) or `//host`: not drive paths. */
export function isExternalUrl(url: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith("//")
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/** Resolves `path` against `baseDir`; null above the drive root, empty, or into internal folders. */
export function resolveRelativeKey(
  baseDir: string,
  path: string
): string | null {
  const clean = path.split(/[?#]/)[0] ?? ""
  // eslint-disable-next-line no-control-regex -- control characters are never valid in a key
  if (!clean || clean.includes("\\") || /[\u0000-\u001f]/.test(clean))
    return null
  const parts = clean.startsWith("/") ? [] : baseDir.split("/").filter(Boolean)
  for (const segment of clean.split("/")) {
    if (!segment || segment === ".") continue
    if (segment === "..") {
      if (parts.length === 0) return null
      parts.pop()
      continue
    }
    parts.push(segment)
  }
  if (!parts.length) return null
  const key = parts.join("/")
  return key.includes("_$flaredrive$") ? null : key
}

/** True when the path points above the drive root or into internal folders ("outside" rather than "missing"). */
export function escapesDrive(baseDir: string, path: string): boolean {
  const clean = path.split(/[?#]/)[0] ?? ""
  if (!clean) return false
  if (clean.includes("_$flaredrive$")) return true
  let depth = clean.startsWith("/")
    ? 0
    : baseDir.split("/").filter(Boolean).length
  for (const segment of clean.split("/")) {
    if (!segment || segment === ".") continue
    if (segment === "..") {
      if (depth === 0) return true
      depth -= 1
    } else {
      depth += 1
    }
  }
  return false
}

/** The notes' common folder; images must come from its subtree (the root means root level only). */
export function docsScopeOf(keys: readonly string[]): string {
  let common: string[] | null = null
  for (const key of keys) {
    const parts = key.split("/").filter(Boolean)
    parts.pop()
    if (common === null) {
      common = parts
      continue
    }
    let i = 0
    while (i < common.length && i < parts.length && common[i] === parts[i])
      i += 1
    common = common.slice(0, i)
  }
  return (common ?? []).join("/")
}

export function isInDocsScope(key: string, scope: string): boolean {
  if (
    !key ||
    key.startsWith("/") ||
    key.endsWith("/") ||
    key.includes("\\") ||
    key.includes("_$flaredrive$")
  )
    return false
  if (key.split("/").some((part) => !part || part === "." || part === ".."))
    return false
  return scope ? key.startsWith(`${scope}/`) : !key.includes("/")
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

function assetHref(rel: string): string {
  return rel.split("/").map(encodeURIComponent).join("/")
}

/* ---------------------------------------------------------------------------------------------- */
/* markdown-it                                                                                     */

function obsidianEmbedRule(state: StateInline, silent: boolean): boolean {
  const { src, pos } = state
  if (src.charCodeAt(pos) !== 0x21 /* ! */ || !src.startsWith("[[", pos + 1))
    return false
  const end = src.indexOf("]]", pos + 3)
  if (end < 0) return false
  const inner = src.slice(pos + 3, end)
  if (!inner.trim() || /[\n[\]]/.test(inner)) return false
  if (!silent) {
    const [target = "", ...rest] = inner.split("|")
    const token = state.push("obsidian_embed", "img", 0)
    token.meta = {
      target: target.trim(),
      option: rest.join("|").trim(),
      raw: src.slice(pos, end + 2),
    }
  }
  state.pos = end + 2
  return true
}

function wikilinkRule(state: StateInline, silent: boolean): boolean {
  const { src, pos } = state
  if (!src.startsWith("[[", pos)) return false
  const end = src.indexOf("]]", pos + 2)
  if (end < 0) return false
  const inner = src.slice(pos + 2, end)
  if (!inner.trim() || /[\n[\]]/.test(inner)) return false
  if (!silent) {
    const [targetPart = "", ...aliasParts] = inner.split("|")
    const hashIndex = targetPart.indexOf("#")
    const target = (
      hashIndex >= 0 ? targetPart.slice(0, hashIndex) : targetPart
    ).trim()
    const token = state.push("wikilink", "a", 0)
    token.meta = {
      target,
      alias: aliasParts.join("|").trim(),
      raw: src.slice(pos, end + 2),
    }
  }
  state.pos = end + 2
  return true
}

function wikiKey(name: string): string {
  return stemOf(name.split("/").pop() || name)
    .trim()
    .toLowerCase()
}

/**
 * How a Markdown link to another note is rewritten: `null` = not a note link (render as is),
 * `""` = a note that is not part of this publish (keep the text only), otherwise the new href.
 */
function markdownLinkTarget(
  href: string,
  env: RenderEnv | undefined
): string | null {
  if (!env?.pages || !href || isExternalUrl(href) || href.startsWith("#"))
    return null
  const hashIndex = href.indexOf("#")
  const pathPart = hashIndex >= 0 ? href.slice(0, hashIndex) : href
  const hash = hashIndex >= 0 ? href.slice(hashIndex) : ""
  const decoded = safeDecode(pathPart)
  if (!isMarkdownName(decoded.split("?")[0] ?? "")) return null
  const key = resolveRelativeKey(env.docDir, decoded)
  const page = key ? env.pages.get(key) : undefined
  return page ? `${encodeURIComponent(page)}${hash}` : ""
}

type Rules = DocsMarkdown["renderer"]["rules"]

export function createDocsMarkdown(Ctor: typeof MarkdownIt): DocsMarkdown {
  const md = new Ctor({
    html: false,
    linkify: false,
    typographer: false,
    breaks: false,
  })
  md.inline.ruler.before("image", "obsidian_embed", obsidianEmbedRule)
  md.inline.ruler.before("link", "wikilink", wikilinkRule)
  const rules = md.renderer.rules as Rules

  const defaultImage = rules.image!
  rules.image = (tokens, idx, options, rawEnv, self) => {
    const env = rawEnv as RenderEnv | undefined
    const token = tokens[idx]!
    const src = attr(token, "src")
    if (isExternalUrl(src)) return defaultImage(tokens, idx, options, env, self)
    const target = md.normalizeLinkText(src)
    const rel = env?.images?.get(refId("md", env.docDir, target))
    if (rel) {
      // The same tokens render more than once (retries), so the src is put back afterwards.
      token.attrSet("src", assetHref(rel))
      try {
        return defaultImage(tokens, idx, options, env, self)
      } finally {
        token.attrSet("src", src)
      }
    }
    return escapeHtml(`![${token.content}](${target})`)
  }

  rules.obsidian_embed = (tokens, idx, _options, rawEnv) => {
    const env = rawEnv as RenderEnv | undefined
    const meta = tokens[idx]!.meta as {
      target: string
      option: string
      raw: string
    }
    const rel = env?.images?.get(refId("wiki", env.docDir, meta.target))
    if (!rel) return escapeHtml(meta.raw)
    const alt = (meta.target.split("/").pop() || meta.target).replace(
      /\.[^.]+$/,
      ""
    )
    const width = /^(\d{1,4})(x\d{1,4})?$/.exec(meta.option)?.[1]
    const widthAttr = width ? ` width="${width}"` : ""
    return `<img src="${escapeHtml(assetHref(rel))}" alt="${escapeHtml(alt)}"${widthAttr}>`
  }

  rules.wikilink = (tokens, idx, _options, rawEnv) => {
    const env = rawEnv as RenderEnv | undefined
    const meta = tokens[idx]!.meta as {
      target: string
      alias: string
      raw: string
    }
    const docKey = env?.wikiTargets?.get(wikiKey(meta.target))
    const page = docKey ? env?.pages.get(docKey) : undefined
    if (!page) return escapeHtml(meta.raw)
    return `<a href="${escapeHtml(encodeURIComponent(page))}">${escapeHtml(meta.alias || meta.target)}</a>`
  }

  const defaultLinkOpen =
    rules.link_open ??
    ((tokens, idx, options, _env, self) =>
      self.renderToken(tokens, idx, options))
  rules.link_open = (tokens, idx, options, rawEnv, self) => {
    const env = rawEnv as RenderEnv | undefined
    const token = tokens[idx]!
    const href = attr(token, "href")
    const target = markdownLinkTarget(href, env)
    if (target === null) return defaultLinkOpen(tokens, idx, options, env, self)
    // A note that is not published: the site has no such page, so only the text stays.
    if (!target) return ""
    token.attrSet("href", target)
    try {
      return defaultLinkOpen(tokens, idx, options, env, self)
    } finally {
      token.attrSet("href", href)
    }
  }
  const defaultLinkClose =
    rules.link_close ??
    ((tokens, idx, options, _env, self) =>
      self.renderToken(tokens, idx, options))
  rules.link_close = (tokens, idx, options, rawEnv, self) => {
    const env = rawEnv as RenderEnv | undefined
    // Links do not nest: the nearest earlier link_open is the matching one.
    for (let i = idx - 1; i >= 0; i -= 1) {
      if (tokens[i]!.type !== "link_open") continue
      if (markdownLinkTarget(attr(tokens[i]!, "href"), env) === "") return ""
      break
    }
    return defaultLinkClose(tokens, idx, options, env, self)
  }
  return md
}

let markdownPromise: Promise<DocsMarkdown> | null = null

/** markdown-it ships as its own chunk; it loads when the first docs publish opens. */
export function loadDocsMarkdown(): Promise<DocsMarkdown> {
  markdownPromise ??= import("markdown-it").then((module) =>
    createDocsMarkdown(module.default)
  )
  return markdownPromise
}

/* ---------------------------------------------------------------------------------------------- */
/* Parsing                                                                                         */

function inlineText(token: Token): string {
  return (token.children ?? [])
    .map((child) => {
      if (child.type === "text" || child.type === "code_inline")
        return child.content
      if (child.type === "softbreak" || child.type === "hardbreak") return " "
      if (child.type === "image") return child.content
      if (child.type === "wikilink")
        return (
          (child.meta?.alias as string) || (child.meta?.target as string) || ""
        )
      return ""
    })
    .join("")
    .trim()
}

export function parseDoc(
  md: DocsMarkdown,
  file: Pick<ListItem, "key" | "name" | "size">,
  text: string
): ParsedDoc {
  const dir = dirOfKey(file.key)
  const tokens = md.parse(text, {})
  let title = ""
  const refs: ParsedDoc["refs"] = []
  const seen = new Set<string>()
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!
    if (
      !title &&
      token.type === "heading_open" &&
      token.tag === "h1" &&
      tokens[i + 1]?.type === "inline"
    ) {
      title = inlineText(tokens[i + 1]!)
    }
    if (token.type !== "inline") continue
    for (const child of token.children ?? []) {
      let ref: { kind: ImageRefKind; target: string } | null = null
      if (child.type === "image") {
        const src = attr(child, "src")
        if (src && !isExternalUrl(src))
          ref = { kind: "md", target: md.normalizeLinkText(src) }
      } else if (child.type === "obsidian_embed") {
        ref = { kind: "wiki", target: String(child.meta?.target ?? "") }
      }
      if (!ref || !ref.target) continue
      const id = refId(ref.kind, dir, ref.target)
      if (seen.has(id)) continue
      seen.add(id)
      refs.push(ref)
    }
  }
  return {
    key: file.key,
    name: file.name,
    size: file.size,
    dir,
    title: title.slice(0, 200) || stemOf(file.name),
    tokens,
    refs,
  }
}

export function sortDocs<T extends { name: string }>(docs: T[]): T[] {
  return [...docs].sort((a, b) =>
    a.name.localeCompare(b.name, "en", { numeric: true })
  )
}

/* ---------------------------------------------------------------------------------------------- */
/* Finding images                                                                                  */

/** Folder names Obsidian vaults keep attachments in. */
export const ATTACHMENT_DIRS = [
  "attachments",
  "Attachments",
  "assets",
  "images",
  "img",
  "附件",
  "_resources",
]
/** Name searches allowed per publish (each one lists a subtree). */
export const DOCS_SEARCH_LOOKUPS = 20

export interface DocsLookupIO {
  listDir: (dir: string) => Promise<ListItem[]>
  /** Exact file-name search inside `prefix` ("<scope>/"). */
  search?: (name: string, prefix: string) => Promise<ListItem[]>
}

export interface ResolvedImages {
  /** refId → drive key of the image. */
  byRef: Map<string, string>
  /** Distinct images in first-use order. */
  images: ListItem[]
  /** Raster references that were not found inside the published folder. */
  missing: number
  /** References pointing outside the published folder (not copied). */
  outOfScope: number
}

function ancestorsOf(dir: string): string[] {
  const parts = dir.split("/").filter(Boolean)
  const out: string[] = []
  for (let i = parts.length; i >= 0; i -= 1)
    out.push(parts.slice(0, i).join("/"))
  return out
}

/** Runs `task` over `items` with at most `limit` in flight; results keep their order. */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<R>
): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (next < items.length) {
        const index = next++
        out[index] = await task(items[index]!)
      }
    }
  )
  await Promise.all(workers)
  return out
}

function limiter(limit: number) {
  let active = 0
  const queue: (() => void)[] = []
  const release = () => {
    active -= 1
    queue.shift()?.()
  }
  return async <R>(task: () => Promise<R>): Promise<R> => {
    if (active >= limit)
      await new Promise<void>((resolve) => queue.push(resolve))
    active += 1
    try {
      return await task()
    } finally {
      release()
    }
  }
}

/** Finds the referenced raster images, only inside the published folder (the server re-checks). */
export async function resolveDocImages(
  docs: readonly ParsedDoc[],
  io: DocsLookupIO,
  scopeArg?: string
): Promise<ResolvedImages> {
  const scope = scopeArg ?? docsScopeOf(docs.map((doc) => doc.key))
  const inScope = (key: string | null): key is string =>
    Boolean(key) && isInDocsScope(key as string, scope)
  const scopedAncestors = (dir: string) =>
    ancestorsOf(dir).filter((a) =>
      scope ? a === scope || a.startsWith(`${scope}/`) : a === ""
    )
  const ioLimit = limiter(4)
  const listings = new Map<string, Promise<ListItem[]>>()
  const list = (dir: string) => {
    let pending = listings.get(dir)
    if (!pending) {
      pending = ioLimit(() => io.listDir(dir)).catch(() => [] as ListItem[])
      listings.set(dir, pending)
    }
    return pending
  }
  const fileAt = async (key: string): Promise<ListItem | null> =>
    (await list(dirOfKey(key))).find(
      (item) => !item.isDir && item.key === key
    ) ?? null
  const hasSubdir = async (dir: string, name: string) =>
    (await list(dir)).some((item) => item.isDir && item.name === name)

  const searchCache = new Map<string, Promise<ListItem[]>>()
  let searches = 0
  const searchByName = (name: string): Promise<ListItem[]> => {
    if (!io.search || !scope) return Promise.resolve([])
    let pending = searchCache.get(name)
    if (!pending) {
      if (searches >= DOCS_SEARCH_LOOKUPS) return Promise.resolve([])
      searches += 1
      const search = io.search
      pending = ioLimit(() => search(name, `${scope}/`)).catch(
        () => [] as ListItem[]
      )
      searchCache.set(name, pending)
    }
    return pending
  }

  type RefResult =
    | { kind: "skip" }
    | { kind: "out" }
    | { kind: "missing" }
    | { kind: "found"; item: ListItem }

  const resolveRef = async (
    doc: ParsedDoc,
    ref: ParsedDoc["refs"][number]
  ): Promise<RefResult> => {
    // Embedded notes, PDFs and SVGs are not copied and keep their text: neither missing nor outside.
    if (!isRasterName(ref.target)) return { kind: "skip" }
    let found: ListItem | null = null
    if (ref.kind === "md") {
      const key = resolveRelativeKey(doc.dir, ref.target)
      if ((key && !inScope(key)) || (!key && escapesDrive(doc.dir, ref.target)))
        return { kind: "out" }
      if (key) found = await fileAt(key)
    } else {
      const target = ref.target.replace(/^\/+/, "")
      const candidates: string[] = []
      const relative = resolveRelativeKey(doc.dir, target)
      if (inScope(relative)) candidates.push(relative)
      for (const ancestor of scopedAncestors(doc.dir)) {
        const key = resolveRelativeKey(ancestor, target)
        if (inScope(key) && !candidates.includes(key)) candidates.push(key)
      }
      for (const key of candidates) {
        found = await fileAt(key)
        if (found) break
      }
      if (!found && !target.includes("/")) {
        outer: for (const ancestor of scopedAncestors(doc.dir)) {
          for (const sub of ATTACHMENT_DIRS) {
            const key = ancestor
              ? `${ancestor}/${sub}/${target}`
              : `${sub}/${target}`
            if (!inScope(key)) continue
            if (!(await hasSubdir(ancestor, sub))) continue
            found = await fileAt(key)
            if (found) break outer
          }
        }
      }
      if (!found) {
        const base = target.split("/").pop() || target
        const matches = (await searchByName(base)).filter(
          (item) =>
            !item.isDir &&
            item.name === base &&
            (target.includes("/")
              ? item.key.endsWith(`/${target}`) || item.key === target
              : true) &&
            inScope(item.key) &&
            !item.key.startsWith("sites/")
        )
        // Closest to the note first (longest shared folder prefix), then shortest, then by key.
        const score = (key: string) => {
          const a = doc.dir.split("/")
          const b = key.split("/")
          let common = 0
          while (
            common < a.length &&
            common < b.length - 1 &&
            a[common] === b[common]
          )
            common += 1
          return common
        }
        matches.sort(
          (x, y) =>
            score(y.key) - score(x.key) ||
            x.key.length - y.key.length ||
            (x.key < y.key ? -1 : x.key > y.key ? 1 : 0)
        )
        found = matches[0] ?? null
      }
      if (!found) {
        const explicit =
          ref.target.startsWith("/") ||
          (ref.target.split(/[?#]/)[0] ?? "").split("/").includes("..")
        const key = resolveRelativeKey(doc.dir, ref.target)
        if (
          escapesDrive(doc.dir, ref.target) ||
          (explicit && key && !inScope(key))
        )
          return { kind: "out" }
      }
    }
    return found && isRasterName(found.name) && inScope(found.key)
      ? { kind: "found", item: found }
      : { kind: "missing" }
  }

  const order: { id: string; result: Promise<RefResult> }[] = []
  const seen = new Set<string>()
  for (const doc of docs) {
    for (const ref of doc.refs) {
      const id = refId(ref.kind, doc.dir, ref.target)
      if (seen.has(id)) continue
      seen.add(id)
      order.push({ id, result: resolveRef(doc, ref) })
    }
  }

  const byRef = new Map<string, string>()
  const images = new Map<string, ListItem>()
  let missing = 0
  let outOfScope = 0
  for (const { id, result } of order) {
    const outcome = await result
    if (outcome.kind === "out") outOfScope += 1
    else if (outcome.kind === "missing") missing += 1
    else if (outcome.kind === "found") {
      byRef.set(id, outcome.item.key)
      if (!images.has(outcome.item.key))
        images.set(outcome.item.key, outcome.item)
    }
  }
  return { byRef, images: [...images.values()], missing, outOfScope }
}

/* ---------------------------------------------------------------------------------------------- */
/* Rendering                                                                                       */

/** The server caps allocated names at 200 characters; longer note names are shortened up front. */
export const DOCS_PAGE_NAME_MAX = 200

export function desiredPageName(doc: { name: string }): string {
  const stem = stemOf(doc.name).trim() || "page"
  return shortenName(`${stem}.html`, DOCS_PAGE_NAME_MAX)
}

export function isPageNameShortened(doc: { name: string }): boolean {
  const stem = stemOf(doc.name).trim() || "page"
  return desiredPageName(doc) !== `${stem}.html`
}

export function isImageNameShortened(image: { name: string }): boolean {
  return shortenName(image.name, DOCS_PAGE_NAME_MAX) !== image.name
}

export interface RenderedDocsSite {
  pages: { name: string; html: string }[]
  index: string
}

/** Renders the whole site with the names the server allocated (`pageNames[i]` ↔ `docs[i]`). */
export function renderDocsSite(
  md: DocsMarkdown,
  options: {
    lang: SiteLang
    title: string
    docs: readonly ParsedDoc[]
    pageNames: readonly string[]
    byRef: ReadonlyMap<string, string>
    /** Drive key of an image → its `assets/…` path. */
    imageRels: ReadonlyMap<string, string>
  }
): RenderedDocsSite {
  const pages = new Map<string, string>()
  const wikiTargets = new Map<string, string>()
  options.docs.forEach((doc, index) => {
    pages.set(doc.key, options.pageNames[index]!)
    const wiki = wikiKey(doc.name)
    if (!wikiTargets.has(wiki)) wikiTargets.set(wiki, doc.key)
  })
  const nav: DocsNavItem[] = options.docs.map((doc, index) => ({
    href: options.pageNames[index]!,
    title: doc.title,
    file: doc.name,
  }))
  const out: RenderedDocsSite["pages"] = []
  options.docs.forEach((doc, index) => {
    const images = new Map<string, string>()
    for (const ref of doc.refs) {
      const id = refId(ref.kind, doc.dir, ref.target)
      const imageKey = options.byRef.get(id)
      const rel = imageKey ? options.imageRels.get(imageKey) : undefined
      if (rel) images.set(id, rel)
    }
    const env: RenderEnv = {
      docKey: doc.key,
      docDir: doc.dir,
      images,
      pages,
      wikiTargets,
    }
    const bodyHtml = md.renderer.render(
      doc.tokens,
      md.options,
      env as Record<string, unknown>
    )
    out.push({
      name: options.pageNames[index]!,
      html: renderDocsPage({
        lang: options.lang,
        siteTitle: options.title,
        pageTitle: doc.title,
        nav,
        current: options.pageNames[index]!,
        bodyHtml,
      }),
    })
  })
  return {
    pages: out,
    index: renderDocsIndex({
      lang: options.lang,
      siteTitle: options.title,
      nav,
    }),
  }
}

/* ---------------------------------------------------------------------------------------------- */
/* Preparing a publish                                                                             */

/** Per page allowance for the title/language that the estimate cannot know. */
const PAGE_SLACK_BYTES = 512

export interface DocsPrepared {
  md: DocsMarkdown
  docs: ParsedDoc[]
  images: ListItem[]
  byRef: Map<string, string>
  missing: number
  outOfScope: number
  /** Notes whose page name is shortened. */
  shortened: number
  shortenedImages: number
  /** Estimated bytes of the published site (rendered pages + images), as the server counts them. */
  bytes: number
}

export interface DocsPrepareIO extends DocsLookupIO {
  readText: (key: string) => Promise<string>
}

export function estimateDocsBytes(
  md: DocsMarkdown,
  docs: readonly ParsedDoc[],
  images: readonly ListItem[],
  byRef: ReadonlyMap<string, string>,
  title: string
): number {
  const encoder = new TextEncoder()
  const site = renderDocsSite(md, {
    lang: "en",
    title,
    docs,
    pageNames: docs.map(desiredPageName),
    byRef,
    imageRels: new Map(
      images.map((image) => [image.key, `assets/${image.name}`])
    ),
  })
  const html =
    site.pages.reduce(
      (sum, page) => sum + encoder.encode(page.html).length,
      0
    ) + encoder.encode(site.index).length
  return (
    html +
    (docs.length + 1) * PAGE_SLACK_BYTES +
    images.reduce((sum, image) => sum + image.size, 0)
  )
}

export type DocsIssue =
  | { type: "empty" }
  | { type: "count"; count: number; docs: number; images: number; max: number }
  | { type: "size"; bytes: number; max: number }

export function docsIssue(
  docs: number,
  images: number,
  bytes: number
): DocsIssue | null {
  const limits = SITE_LIMITS.docs
  if (docs <= 0) return { type: "empty" }
  if (docs + images > limits.files)
    return {
      type: "count",
      count: docs + images,
      docs,
      images,
      max: limits.files,
    }
  if (bytes > limits.bytes) return { type: "size", bytes, max: limits.bytes }
  return null
}

/** Reads, parses and resolves the notes; no site is touched yet. */
export async function prepareDocs(
  files: readonly ListItem[],
  io: DocsPrepareIO,
  title: string,
  signal?: AbortSignal
): Promise<DocsPrepared> {
  const md = await loadDocsMarkdown()
  const parsed = await mapLimit(files, 4, async (file) => {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError")
    return parseDoc(md, file, await io.readText(file.key))
  })
  const docs = sortDocs(parsed)
  const resolved = await resolveDocImages(
    docs,
    io,
    docsScopeOf(files.map((file) => file.key))
  )
  return {
    md,
    docs,
    images: resolved.images,
    byRef: resolved.byRef,
    missing: resolved.missing,
    outOfScope: resolved.outOfScope,
    shortened: docs.filter(isPageNameShortened).length,
    shortenedImages: resolved.images.filter(isImageNameShortened).length,
    bytes: estimateDocsBytes(md, docs, resolved.images, resolved.byRef, title),
  }
}
