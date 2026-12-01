/**
 * Zero-JS HTML page for `GET /webdav/<folder>/` (browsers and "open in browser" links).
 * Rendering and escaping only; entries and their order come from the caller.
 */
import { escapeHtml } from "../core/security"
import { DAV_MOUNT } from "./context"
import { encodeKeyForUrl } from "../core/paths"

export type ListingLang = "zh" | "en"

export interface ListingEntry {
  name: string
  href: string
  isCollection: boolean
  /** Folders show no size or date. */
  size: number | null
  modified: Date | null
  contentType: string
}

const TEXT: Record<
  ListingLang,
  { root: string; empty: string; items: (n: number) => string }
> = {
  zh: { root: "根目录", empty: "此文件夹为空", items: (n) => `${n} 项` },
  en: {
    root: "Root",
    empty: "This folder is empty",
    items: (n) => `${n} ${n === 1 ? "item" : "items"}`,
  },
}

/** The first Accept-Language entry decides (same rule as the share landing page). */
export function listingLang(request: Request): ListingLang {
  const first = (request.headers.get("Accept-Language") ?? "")
    .split(",")[0]!
    .trim()
    .toLowerCase()
  return first.startsWith("zh") ? "zh" : "en"
}

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return ""
  const units = ["B", "KB", "MB", "GB", "TB"]
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`
}

/** UTC date (the page has no script to localise times). */
function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function iconKind(entry: ListingEntry): string {
  if (entry.isCollection) return "folder"
  const type = entry.contentType.toLowerCase()
  if (type.startsWith("image/")) return "image"
  if (type.startsWith("video/")) return "video"
  if (type.startsWith("audio/")) return "audio"
  if (/zip|gzip|x-tar|7z|rar/.test(type)) return "archive"
  return "file"
}

const ICONS = `
<symbol id="li-folder" viewBox="0 0 16 16"><path d="M2.5 5c0-.8.7-1.5 1.5-1.5h2.4c.45 0 .87.2 1.15.55l.75.95h3.95c.8 0 1.45.65 1.45 1.45v5.1c0 .8-.65 1.45-1.45 1.45H4c-.8 0-1.5-.7-1.5-1.5z" fill="currentColor"/></symbol>
<symbol id="li-file" viewBox="0 0 16 16"><path d="M4 2.5h4.6l3.4 3.4v6.9c0 .7-.6 1.2-1.2 1.2H4c-.7 0-1.2-.5-1.2-1.2V3.7c0-.7.5-1.2 1.2-1.2z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8.4 2.9V6h3.3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></symbol>
<symbol id="li-image" viewBox="0 0 16 16"><rect x="2.4" y="2.4" width="11.2" height="11.2" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="5.9" cy="6" r="1.15" fill="currentColor"/><path d="M3.4 11.6l2.7-2.9 2.3 2.3 1.8-1.8 2.4 2.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></symbol>
<symbol id="li-video" viewBox="0 0 16 16"><rect x="2" y="2.8" width="12" height="10.4" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M6.7 5.8l3.4 2.2-3.4 2.2z" fill="currentColor"/></symbol>
<symbol id="li-audio" viewBox="0 0 16 16"><path d="M6.1 11.9V4.5l6.1-1.3v7.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="4.4" cy="12" r="1.7" fill="currentColor"/><circle cx="10.5" cy="10.7" r="1.7" fill="currentColor"/></symbol>
<symbol id="li-archive" viewBox="0 0 16 16"><rect x="2.8" y="2.4" width="10.4" height="11.2" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 2.6v10.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="1.7 1.7"/></symbol>`

// Neutral Luma-style palette shared with the web app; the brand orange marks folders and the current crumb.
const CSS = `
:root {
  color-scheme: light dark;
  --bg: #f5f5f5; --card: #ffffff; --ink: #171717; --muted: #737373;
  --line: rgba(0, 0, 0, .07); --hover: rgba(0, 0, 0, .04);
  --brand: #e1620e; --c-image: #16a34a; --c-video: #2563eb; --c-audio: #9333ea; --c-archive: #b45309; --c-file: #737373;
  --shadow: 0 1px 2px rgba(0, 0, 0, .04), 0 12px 32px -12px rgba(0, 0, 0, .12);
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0a0a0a; --card: #171717; --ink: #fafafa; --muted: #a3a3a3;
    --line: rgba(255, 255, 255, .08); --hover: rgba(255, 255, 255, .05);
    --brand: #fb923c; --c-image: #4ade80; --c-video: #60a5fa; --c-audio: #c084fc; --c-archive: #fbbf24; --c-file: #a3a3a3;
    --shadow: 0 1px 2px rgba(0, 0, 0, .5), 0 12px 32px -12px rgba(0, 0, 0, .6);
  }
}
* { box-sizing: border-box; }
body {
  margin: 0; min-height: 100vh; background: var(--bg); color: var(--ink);
  display: flex; justify-content: center; padding: 40px 16px 56px;
  font: 15px/1.5 "Inter", ui-sans-serif, system-ui, -apple-system, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif;
  -webkit-font-smoothing: antialiased;
}
main { width: 100%; max-width: 760px; }
.brand { display: flex; align-items: center; gap: 10px; margin: 0 6px 18px; font-weight: 600; font-size: 1rem; letter-spacing: -.01em; }
.brand img { width: 24px; height: 24px; border-radius: 7px; display: block; }
.card { background: var(--card); border-radius: 24px; box-shadow: var(--shadow); padding: 14px; }
.head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 6px 10px 12px; border-bottom: 1px solid var(--line); margin-bottom: 6px; }
.crumbs { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 6px; font-size: .9rem; min-width: 0; }
.crumbs a { color: var(--muted); text-decoration: none; border-radius: 999px; padding: 2px 8px; }
.crumbs a:hover { color: var(--ink); background: var(--hover); }
.crumbs .sep { color: var(--muted); opacity: .5; }
.crumbs .cur { color: var(--brand); font-weight: 600; padding: 2px 8px; }
.count { color: var(--muted); font-size: .8rem; white-space: nowrap; font-variant-numeric: tabular-nums; }
.empty { color: var(--muted); text-align: center; padding: 40px 0 32px; margin: 0; }
.list { list-style: none; margin: 0; padding: 0; }
.row { display: flex; align-items: center; gap: 12px; padding: 9px 10px; border-radius: 14px; text-decoration: none; color: inherit; }
.row:hover { background: var(--hover); }
.row .icon { width: 18px; height: 18px; flex: none; }
.row .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row.dir .name { font-weight: 600; }
.row .size, .row .date { flex: none; color: var(--muted); font-size: .82rem; font-variant-numeric: tabular-nums; }
.row .size { min-width: 64px; text-align: right; }
.row .date { min-width: 84px; text-align: right; }
.kind-folder { color: var(--brand); } .kind-image { color: var(--c-image); } .kind-video { color: var(--c-video); }
.kind-audio { color: var(--c-audio); } .kind-archive { color: var(--c-archive); } .kind-file { color: var(--c-file); }
@media (max-width: 520px) { .row .date { display: none; } }
`

function renderCrumbs(path: string, rootLabel: string): string {
  const parts = path ? path.split("/") : []
  const nodes = [`<a href="${DAV_MOUNT}/">${escapeHtml(rootLabel)}</a>`]
  parts.forEach((part, index) => {
    if (index === parts.length - 1) {
      nodes.push(`<span class="cur">${escapeHtml(part)}</span>`)
    } else {
      const href = `${DAV_MOUNT}/${encodeKeyForUrl(parts.slice(0, index + 1).join("/"))}/`
      nodes.push(`<a href="${escapeHtml(href)}">${escapeHtml(part)}</a>`)
    }
  })
  return nodes.join(`<span class="sep" aria-hidden="true">/</span>`)
}

export function renderListingPage(options: {
  lang: ListingLang
  path: string
  entries: ListingEntry[]
}): string {
  const t = TEXT[options.lang]
  const rows = options.entries
    .map((entry) => {
      const kind = iconKind(entry)
      const size = entry.size !== null ? formatSize(entry.size) : ""
      const date = entry.modified !== null ? formatDate(entry.modified) : ""
      return `<li><a class="row${entry.isCollection ? " dir" : ""}" href="${escapeHtml(entry.href)}">
  <svg class="icon kind-${kind}" aria-hidden="true"><use href="#li-${kind}" /></svg>
  <span class="name">${escapeHtml(entry.name)}</span>
  <span class="size">${escapeHtml(size)}</span>
  <span class="date">${escapeHtml(date)}</span>
</a></li>`
    })
    .join("\n")
  const title = options.path || t.root
  return `<!DOCTYPE html>
<html lang="${options.lang === "zh" ? "zh-CN" : "en"}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)} · Davflare</title>
<link rel="icon" href="/favicon.png">
<style>${CSS}</style>
</head>
<body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${ICONS}</defs></svg>
<main>
  <header class="brand"><img src="/favicon.png" alt="" width="24" height="24">Davflare</header>
  <section class="card">
    <div class="head">
      <nav class="crumbs" aria-label="Breadcrumb">${renderCrumbs(options.path, t.root)}</nav>
      <span class="count">${escapeHtml(t.items(options.entries.length))}</span>
    </div>
    ${rows ? `<ul class="list">${rows}</ul>` : `<p class="empty">${escapeHtml(t.empty)}</p>`}
  </section>
</main>
</body>
</html>`
}
