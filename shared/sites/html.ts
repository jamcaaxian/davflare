/**
 * The page shell for generated sites (album, directory, docs, podcast, downloads, bookshelf, nav).
 * Isomorphic on purpose: docs pages are rendered in the browser (Markdown), everything else in
 * the Worker, and both must look identical. Pages are self-contained (inline CSS, no web fonts,
 * no third-party requests) and work without JavaScript; only the album adds a tiny lightbox.
 */
import type { SiteLang } from "../api/sites"

export function escapeHtml(value: string): string {
  return (
    value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;")
      // eslint-disable-next-line no-control-regex -- strip NUL bytes from user text
      .replace(/\u0000/g, "")
  )
}

/** JSON inside `<script type="application/json">` that cannot close the element. */
export function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029")
}

/** `<a href>` for a sibling file (one path segment, percent-encoded). */
export function hrefFor(name: string): string {
  return escapeHtml(encodeURIComponent(name))
}

/** Zero-JS pages cannot localise times; show UTC and keep the ISO value for machines. */
export function siteTime(
  value: string | null | undefined
): { iso: string; text: string } | null {
  const time = value ? Date.parse(value) : NaN
  if (!Number.isFinite(time)) return null
  const iso = new Date(time).toISOString()
  return { iso, text: iso.slice(0, 10) }
}

/* ---------------------------------------------------------------------------------------------- */
/* Icons (lucide geometry, stroke = currentColor)                                                 */

const ICON_PATHS = {
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
  folder:
    '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  image:
    '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>',
  video:
    '<path d="m16 13 5.22 3.48a.5.5 0 0 0 .78-.42V7.94a.5.5 0 0 0-.76-.43L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
  audio:
    '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  archive:
    '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
  book: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/>',
  code: '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>',
  text: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  download:
    '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  external:
    '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  rss: '<path d="M4 11a9 9 0 0 1 9 9"/><path d="M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  compass:
    '<circle cx="12" cy="12" r="10"/><path d="m16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z"/>',
} as const

export type SiteIcon = keyof typeof ICON_PATHS

export function icon(name: SiteIcon, className = "i"): string {
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`
}

const ICON_BY_EXT: Record<string, SiteIcon> = {
  jpg: "image",
  jpeg: "image",
  png: "image",
  gif: "image",
  webp: "image",
  avif: "image",
  heic: "image",
  svg: "image",
  mp4: "video",
  m4v: "video",
  mov: "video",
  webm: "video",
  mkv: "video",
  mp3: "audio",
  m4a: "audio",
  aac: "audio",
  ogg: "audio",
  opus: "audio",
  wav: "audio",
  flac: "audio",
  zip: "archive",
  "7z": "archive",
  rar: "archive",
  tar: "archive",
  gz: "archive",
  tgz: "archive",
  bz2: "archive",
  xz: "archive",
  dmg: "archive",
  pkg: "archive",
  deb: "archive",
  rpm: "archive",
  apk: "archive",
  msi: "archive",
  exe: "archive",
  appimage: "archive",
  pdf: "book",
  epub: "book",
  js: "code",
  ts: "code",
  json: "code",
  html: "code",
  css: "code",
  py: "code",
  sh: "code",
  go: "code",
  rs: "code",
  md: "text",
  txt: "text",
  csv: "text",
  log: "text",
}

export function iconForName(name: string): SiteIcon {
  const dot = name.lastIndexOf(".")
  return dot > 0
    ? (ICON_BY_EXT[name.slice(dot + 1).toLowerCase()] ?? "file")
    : "file"
}

/* ---------------------------------------------------------------------------------------------- */
/* Styles — Luma: neutral surfaces, soft elevation, generous radius, one warm accent              */

export const SITE_CSS = `
:root{color-scheme:light dark;--bg:#f6f6f5;--surface:#fff;--raised:#fbfbfa;--ink:#171717;--ink-2:#404040;
--muted:#737373;--line:rgba(10,10,10,.07);--hover:rgba(10,10,10,.045);--brand:#e5631d;--brand-ink:#b8470c;
--brand-soft:rgba(229,99,29,.1);--shadow:0 1px 2px rgba(10,10,10,.04),0 10px 30px -12px rgba(10,10,10,.14);
--shadow-lift:0 2px 4px rgba(10,10,10,.05),0 18px 40px -14px rgba(10,10,10,.22);--radius:24px}
@media (prefers-color-scheme:dark){:root{--bg:#0b0b0b;--surface:#161616;--raised:#1d1d1d;--ink:#f5f5f5;--ink-2:#d4d4d4;
--muted:#a1a1a1;--line:rgba(255,255,255,.08);--hover:rgba(255,255,255,.06);--brand:#f59a4a;--brand-ink:#f8b073;
--brand-soft:rgba(245,154,74,.14);--shadow:0 0 0 1px rgba(255,255,255,.06),0 10px 30px -12px rgba(0,0,0,.7);
--shadow-lift:0 0 0 1px rgba(255,255,255,.09),0 18px 40px -14px rgba(0,0,0,.8)}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;min-height:100vh;background:var(--bg);color:var(--ink);font:15px/1.55 Inter,-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",
"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",system-ui,sans-serif;-webkit-font-smoothing:antialiased;
font-feature-settings:"cv11","ss03";text-rendering:optimizeLegibility}
a{color:inherit}
.wrap{width:100%;max-width:1040px;margin:0 auto;padding:clamp(28px,6vw,64px) clamp(16px,4vw,32px) 56px}
.wrap.wide{max-width:1360px}
.hero{margin:0 4px 28px}
.eyebrow{display:inline-flex;align-items:center;gap:8px;margin:0 0 14px;padding:5px 12px 5px 8px;border-radius:999px;
background:var(--brand-soft);color:var(--brand-ink);font-size:12.5px;font-weight:600;letter-spacing:.01em}
.eyebrow .i{width:15px;height:15px}
h1{margin:0;font-size:clamp(1.9rem,1.2rem + 2.4vw,3rem);line-height:1.08;letter-spacing:-.03em;font-weight:650;text-wrap:balance}
.meta{margin:12px 0 0;color:var(--muted);font-size:14.5px;font-variant-numeric:tabular-nums}
.meta a{color:var(--brand-ink);font-weight:600;text-decoration:none}
.meta a:hover{text-decoration:underline}
.card{background:var(--surface);border-radius:var(--radius);box-shadow:var(--shadow);padding:8px}
.card+.card,.section+.section{margin-top:20px}
.empty{margin:0;padding:56px 16px;text-align:center;color:var(--muted)}
.i{width:18px;height:18px;flex:none}
.rows{list-style:none;margin:0;padding:0}
.row{display:flex;align-items:center;gap:14px;padding:10px 12px;border-radius:16px;min-width:0;text-decoration:none;transition:background .15s ease}
.row:hover{background:var(--hover)}
.badge{display:grid;place-items:center;width:40px;height:40px;flex:none;border-radius:12px;background:var(--raised);
box-shadow:inset 0 0 0 1px var(--line);color:var(--muted)}
.badge.brand{background:var(--brand-soft);box-shadow:none;color:var(--brand-ink)}
.row .body{display:flex;flex-direction:column;min-width:0;flex:1}
.row .name{font-weight:550;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.row .sub{color:var(--muted);font-size:13px;font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pill{display:inline-flex;align-items:center;gap:6px;flex:none;padding:7px 14px;border-radius:999px;background:var(--ink);color:var(--surface);
font-size:13px;font-weight:600;text-decoration:none;white-space:nowrap;transition:transform .15s ease,opacity .15s ease}
.pill:hover{opacity:.9}.pill:active{transform:scale(.97)}
.pill.ghost{background:var(--hover);color:var(--ink)}
.pill .i{width:15px;height:15px}
.note{margin:18px 6px 0;color:var(--muted);font-size:13.5px}
.foot{margin:40px 4px 0;color:var(--muted);font-size:12.5px;display:flex;align-items:center;gap:8px}
.foot b{width:8px;height:8px;border-radius:99px;background:var(--brand);display:inline-block}
code,kbd,pre{font-family:ui-monospace,"SF Mono",SFMono-Regular,Menlo,Consolas,monospace;font-size:.88em}
details.hash{min-width:0}details.hash summary{cursor:pointer;color:var(--muted);font-size:12.5px;list-style:none}
details.hash summary::-webkit-details-marker{display:none}
details.hash code{display:block;margin-top:6px;padding:8px 10px;border-radius:10px;background:var(--hover);word-break:break-all;font-size:12px}
.grid-groups{display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(280px,1fr))}
.group{background:var(--surface);border-radius:var(--radius);box-shadow:var(--shadow);padding:16px 8px 8px}
.group h2{margin:0 12px 6px;font-size:13px;font-weight:600;color:var(--muted);letter-spacing:.02em;text-transform:uppercase}
.avatar{display:grid;place-items:center;width:32px;height:32px;flex:none;border-radius:10px;background:var(--brand-soft);color:var(--brand-ink);
font-weight:650;font-size:13px}
.dead{opacity:.55}
.md{max-width:72ch;overflow-wrap:break-word;line-height:1.7}
.md>:first-child{margin-top:0}
.md h1,.md h2,.md h3,.md h4{line-height:1.25;margin:1.7em 0 .55em;letter-spacing:-.015em;font-weight:650}
.md h1{font-size:1.9rem}.md h2{font-size:1.4rem}.md h3{font-size:1.15rem}
.md p,.md ul,.md ol,.md blockquote,.md pre,.md table,.md figure{margin:0 0 1.1em}
.md a{color:var(--brand-ink);text-decoration-thickness:1px;text-underline-offset:3px}
.md img{max-width:100%;height:auto;border-radius:14px}
.md code{background:var(--hover);padding:.15em .4em;border-radius:6px}
.md pre{background:var(--raised);box-shadow:inset 0 0 0 1px var(--line);padding:14px 16px;border-radius:14px;overflow:auto}
.md pre code{background:none;padding:0}
.md blockquote{margin-left:0;padding:2px 16px;border-left:3px solid var(--brand);color:var(--ink-2)}
.md table{border-collapse:collapse;display:block;overflow-x:auto}
.md th,.md td{border-bottom:1px solid var(--line);padding:8px 12px;text-align:left}
.md hr{border:0;border-top:1px solid var(--line);margin:2em 0}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
`

const HTML_LANG: Record<SiteLang, string> = { zh: "zh-CN", en: "en" }

export interface ShellOptions {
  lang: SiteLang
  title: string
  body: string
  /** Extra page CSS (kind-specific). */
  css?: string
  /** Trusted inline script (album lightbox). */
  script?: string
  /** Wider column (galleries). */
  wide?: boolean
  /** Extra tags for <head> (RSS alternate link…). */
  head?: string
  footer?: string
}

export function siteShell(options: ShellOptions): string {
  const footer = options.footer ?? "Davflare"
  return `<!DOCTYPE html>
<html lang="${HTML_LANG[options.lang]}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="robots" content="noindex">
<title>${escapeHtml(options.title)}</title>
${options.head ?? ""}<style>${SITE_CSS}${options.css ?? ""}</style>
</head>
<body>
<main class="wrap${options.wide ? " wide" : ""}">
${options.body}
<footer class="foot"><b></b>${escapeHtml(footer)}</footer>
</main>
${options.script ?? ""}
</body>
</html>`
}

/** The large title block shared by every kind. */
export function hero(options: {
  eyebrow?: { icon: SiteIcon; text: string }
  title: string
  meta?: string
}): string {
  const eyebrow = options.eyebrow
    ? `<p class="eyebrow">${icon(options.eyebrow.icon)}${escapeHtml(options.eyebrow.text)}</p>`
    : ""
  const meta = options.meta ? `<p class="meta">${options.meta}</p>` : ""
  return `<header class="hero">${eyebrow}<h1>${escapeHtml(options.title)}</h1>${meta}</header>`
}
