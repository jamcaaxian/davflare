/**
 * Shared shell for server-rendered public pages (share landing, extract-code form, file-request
 * upload page). Zero framework, zero external requests: one inline <style> and at most one inline
 * <script>, both allowed by a per-response CSP nonce. The look mirrors the app's Luma tokens
 * (src/index.css) so a visitor lands in the same visual language as the drive.
 */
import { escapeHtml, randomBytes } from "../core/security"

export type PageLang = "zh" | "en"

/** Legacy rule: any `zh` in Accept-Language → Chinese, otherwise English. */
export function pageLang(request: Request): PageLang {
  return (request.headers.get("Accept-Language") || "")
    .toLowerCase()
    .includes("zh")
    ? "zh"
    : "en"
}

export function newNonce(): string {
  let binary = ""
  for (const byte of randomBytes(16)) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/* ------------------------------------------------------------------------------------------ */
/* Icons (lucide geometry, stroke icons render with currentColor).                             */

const STROKE =
  'fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"'

const ICON_PATHS = {
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
  text: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  image:
    '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>',
  video:
    '<rect width="20" height="16" x="2" y="4" rx="3"/><path d="m10 9 5 3-5 3Z"/>',
  audio:
    '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  pdf: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M9 13h6"/><path d="M9 17h3"/>',
  archive:
    '<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><path d="m3.3 7 7.7 4.73a2 2 0 0 0 2 0L20.7 7"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.2"/>',
  download:
    '<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  upload:
    '<path d="M12 13v8"/><path d="M4 14.9A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.24"/><path d="m8 17 4-4 4 4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert:
    '<circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  shield:
    '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
  arrow: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
} as const

export type IconName = keyof typeof ICON_PATHS

export function icon(name: IconName, className = "i"): string {
  return `<svg class="${className}" viewBox="0 0 24 24" ${STROKE} aria-hidden="true">${ICON_PATHS[name]}</svg>`
}

/** Two-tone folder (same geometry as the app's FolderGlyph). */
export const FOLDER_GLYPH = `<svg class="folder" viewBox="0 0 48 40" aria-hidden="true"><path d="M4 8.5A4.5 4.5 0 0 1 8.5 4h9.3c1.2 0 2.3.5 3.2 1.3l2.4 2.4c.8.8 2 1.3 3.2 1.3h12.9A4.5 4.5 0 0 1 44 13.5V32a4.5 4.5 0 0 1-4.5 4.5h-31A4.5 4.5 0 0 1 4 32V8.5Z" fill="currentColor" opacity="0.55"/><path d="M4 15.5A4.5 4.5 0 0 1 8.5 11h31a4.5 4.5 0 0 1 4.5 4.5V32a4.5 4.5 0 0 1-4.5 4.5h-31A4.5 4.5 0 0 1 4 32V15.5Z" fill="currentColor"/></svg>`

/** The Davflare mark (cloud with a flare on a warm squircle), as in src/components/logo.tsx. */
const LOGO_MARK = `<svg class="mark" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="df-fill" x1="4" y1="2" x2="28" y2="30" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ffaa4d"/><stop offset="0.55" stop-color="#f2711c"/><stop offset="1" stop-color="#d6451a"/></linearGradient><linearGradient id="df-shine" x1="16" y1="0" x2="16" y2="16" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff" stop-opacity="0.35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><rect width="32" height="32" rx="9" fill="url(#df-fill)"/><rect width="32" height="16" rx="9" fill="url(#df-shine)"/><path d="M10.4 23h11.2a4.7 4.7 0 0 0 .6-9.36 6.3 6.3 0 0 0-12.06 1.48A3.97 3.97 0 0 0 10.4 23Z" fill="#fff"/><path d="m23.6 5.6.74 1.66 1.66.74-1.66.74-.74 1.66-.74-1.66L21.2 8l1.66-.74.74-1.66Z" fill="#fff" fill-opacity="0.92"/></svg>`

/* ------------------------------------------------------------------------------------------ */
/* Styles                                                                                      */

const PAGE_CSS = `
:root {
  color-scheme: light dark;
  --bg: oklch(0.972 0 0);
  --card: oklch(1 0 0);
  --fg: oklch(0.145 0 0);
  --muted: oklch(0.5 0 0);
  --hairline: oklch(0.922 0 0);
  --sunken: oklch(0.965 0 0);
  --primary: oklch(0.205 0 0);
  --primary-fg: oklch(0.985 0 0);
  --secondary: oklch(0.955 0 0);
  --brand: oklch(0.665 0.19 46);
  --brand-strong: oklch(0.545 0.165 42);
  --brand-soft: oklch(0.665 0.19 46 / 0.12);
  --success: oklch(0.6 0.15 155);
  --danger: oklch(0.577 0.245 27.325);
  --ring: oklch(0.708 0 0 / 0.45);
  --shadow: 0 1px 2px oklch(0.2 0 0 / 0.04), 0 16px 48px -12px oklch(0.2 0 0 / 0.14), 0 0 0 1px oklch(0.2 0 0 / 0.04);
  --glow: oklch(0.8 0.12 60 / 0.35);
  --k-folder: oklch(0.66 0.15 248); --k-image: oklch(0.65 0.14 165); --k-video: oklch(0.6 0.19 300);
  --k-audio: oklch(0.64 0.19 350); --k-pdf: oklch(0.6 0.2 25); --k-text: oklch(0.55 0.03 260);
  --k-archive: oklch(0.62 0.11 75); --k-other: oklch(0.56 0.01 260);
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: oklch(0.12 0 0);
    --card: oklch(0.195 0 0);
    --fg: oklch(0.985 0 0);
    --muted: oklch(0.72 0 0);
    --hairline: oklch(1 0 0 / 0.09);
    --sunken: oklch(0.15 0 0);
    --primary: oklch(0.922 0 0);
    --primary-fg: oklch(0.205 0 0);
    --secondary: oklch(0.26 0 0);
    --brand: oklch(0.745 0.165 55);
    --brand-strong: oklch(0.8 0.14 62);
    --brand-soft: oklch(0.745 0.165 55 / 0.16);
    --success: oklch(0.72 0.15 155);
    --danger: oklch(0.704 0.191 22.216);
    --ring: oklch(0.556 0 0 / 0.6);
    --shadow: 0 1px 2px oklch(0 0 0 / 0.5), 0 24px 64px -16px oklch(0 0 0 / 0.7), inset 0 0 0 1px oklch(1 0 0 / 0.06);
    --glow: oklch(0.6 0.14 50 / 0.22);
    --k-folder: oklch(0.74 0.13 245); --k-image: oklch(0.74 0.13 165); --k-video: oklch(0.72 0.16 300);
    --k-audio: oklch(0.74 0.16 350); --k-pdf: oklch(0.7 0.18 25); --k-text: oklch(0.72 0.02 260);
    --k-archive: oklch(0.74 0.1 75); --k-other: oklch(0.7 0.01 260);
  }
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body {
  margin: 0; min-height: 100vh; min-height: 100dvh;
  font: 15px/1.55 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Inter, Roboto, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif;
  color: var(--fg); background: var(--bg);
  background-image: radial-gradient(60rem 26rem at 50% -8rem, var(--glow), transparent 70%);
  background-repeat: no-repeat;
  -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility;
  display: flex; justify-content: center;
}
.shell { width: min(100% - 32px, 560px); padding: max(40px, 8vh) 0 40px; display: flex; flex-direction: column; gap: 20px; }
.shell.wide { width: min(100% - 32px, 820px); }
.brand { display: inline-flex; align-items: center; gap: 10px; align-self: center; color: inherit; text-decoration: none; font-weight: 600; letter-spacing: -0.01em; }
.brand .mark { width: 28px; height: 28px; filter: drop-shadow(0 1px 1px oklch(0.4 0.12 45 / 0.25)); }
.card { background: var(--card); border-radius: 28px; box-shadow: var(--shadow); padding: 28px; }
@media (max-width: 480px) { .card { padding: 22px 20px; border-radius: 24px; } .shell { padding-top: 28px; } }
.hero { display: flex; gap: 16px; align-items: center; }
.tile { flex: 0 0 auto; width: 60px; height: 60px; border-radius: 18px; display: grid; place-items: center; color: var(--tone, var(--k-other)); background: color-mix(in oklch, var(--tone, var(--k-other)) 12%, transparent); }
.tile .i { width: 28px; height: 28px; }
.tile .folder { width: 36px; height: 36px; color: var(--k-folder); }
.tile.brand-tile { color: var(--brand-strong); background: var(--brand-soft); }
.tone-folder { --tone: var(--k-folder); } .tone-image { --tone: var(--k-image); } .tone-video { --tone: var(--k-video); }
.tone-audio { --tone: var(--k-audio); } .tone-pdf { --tone: var(--k-pdf); } .tone-text { --tone: var(--k-text); }
.tone-archive { --tone: var(--k-archive); } .tone-other { --tone: var(--k-other); }
.title { min-width: 0; }
h1 { font-size: 1.3rem; line-height: 1.3; letter-spacing: -0.02em; font-weight: 650; margin: 0; overflow-wrap: anywhere; }
.sub { margin: 4px 0 0; color: var(--muted); font-size: 0.875rem; font-variant-numeric: tabular-nums; }
.sub .dot { padding: 0 6px; opacity: 0.6; }
p { margin: 0; }
.lead { color: var(--muted); font-size: 0.9375rem; margin-top: 10px; text-wrap: pretty; }
.badge { display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 11px; border-radius: 999px; font-size: 0.78rem; font-weight: 600; color: var(--brand-strong); background: var(--brand-soft); white-space: nowrap; }
.badge .i { width: 14px; height: 14px; }
.badge.muted { color: var(--muted); background: var(--secondary); }
.badges { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 18px; }
.preview { margin-top: 22px; border-radius: 20px; overflow: hidden; background: var(--sunken); display: grid; place-items: center; }
.preview img, .preview video { display: block; max-width: 100%; max-height: 62vh; }
.preview audio { width: 100%; margin: 18px; }
.preview iframe { display: block; width: 100%; height: 62vh; border: 0; background: #fff; }
pre.text { margin: 22px 0 0; max-height: 60vh; overflow: auto; padding: 16px 18px; border-radius: 18px; background: var(--sunken);
  font: 13px/1.6 ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace; white-space: pre-wrap; overflow-wrap: anywhere; tab-size: 4; }
.hint { margin-top: 10px; font-size: 0.8125rem; color: var(--muted); }
.actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 24px; }
.btn { appearance: none; border: 0; display: inline-flex; flex: 1 1 160px; align-items: center; justify-content: center; gap: 8px; height: 46px; padding: 0 22px;
  border-radius: 999px; font: inherit; font-weight: 600; text-decoration: none; cursor: pointer; transition: background-color .15s ease, transform .1s ease, opacity .15s ease; }
.btn .i { width: 18px; height: 18px; }
.btn:active { transform: translateY(1px); }
.btn:focus-visible, input:focus-visible { outline: 3px solid var(--ring); outline-offset: 2px; }
.btn-primary { background: var(--primary); color: var(--primary-fg); }
.btn-primary:hover { opacity: 0.9; }
.btn-secondary { background: var(--secondary); color: var(--fg); }
.btn-secondary:hover { background: color-mix(in oklch, var(--secondary), var(--fg) 6%); }
.btn[disabled] { opacity: 0.5; cursor: default; transform: none; }
.meta { display: grid; grid-template-columns: auto 1fr; gap: 8px 16px; margin: 22px 0 0; padding: 16px 18px; border-radius: 18px; background: var(--sunken); font-size: 0.875rem; }
.meta dt { color: var(--muted); }
.meta dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.field { margin-top: 22px; }
.field label { display: block; font-size: 0.8125rem; font-weight: 600; margin: 0 0 8px 4px; }
input[type="text"], input[type="password"] { width: 100%; height: 48px; padding: 0 18px; border-radius: 999px; border: 1px solid var(--hairline); background: var(--sunken);
  color: inherit; font: inherit; font-size: 1rem; letter-spacing: 0.04em; transition: border-color .15s ease, background-color .15s ease; }
input::placeholder { color: var(--muted); letter-spacing: 0; }
.error { display: flex; gap: 8px; align-items: center; margin-top: 12px; font-size: 0.875rem; color: var(--danger); }
.error .i { width: 16px; height: 16px; flex: 0 0 auto; }
.foot { text-align: center; font-size: 0.78rem; color: var(--muted); display: flex; justify-content: center; align-items: center; gap: 6px; }
.foot .i { width: 14px; height: 14px; }
.center { text-align: center; }
.center .tile { margin: 0 auto 16px; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }
`

/* ------------------------------------------------------------------------------------------ */

export interface PageOptions {
  lang: PageLang
  /** Document title (escaped here). */
  title: string
  /** Pre-escaped body markup placed inside `.shell`. */
  body: string
  nonce: string
  /** Extra CSS for this page (trusted, static). */
  css?: string
  /** One inline script (trusted, static). */
  script?: string
  wide?: boolean
  /** Footer line (pre-escaped). */
  footer?: string
}

export function renderPage(options: PageOptions): string {
  const htmlLang = options.lang === "zh" ? "zh-CN" : "en"
  const footer = options.footer ?? ""
  return `<!DOCTYPE html>
<html lang="${htmlLang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(options.title)} · Davflare</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style nonce="${options.nonce}">${PAGE_CSS}${options.css ?? ""}</style>
</head>
<body>
<main class="shell${options.wide ? " wide" : ""}">
<a class="brand" href="/" aria-label="Davflare">${LOGO_MARK}<span>Davflare</span></a>
${options.body}
${footer ? `<footer class="foot">${footer}</footer>` : ""}
</main>${options.script ? `\n<script nonce="${options.nonce}">${options.script}</script>` : ""}
</body>
</html>`
}

export interface PageSecurity {
  /** Extra CSP directives, e.g. `media-src 'self'`. */
  directives?: string[]
  /** Allow the page's own forms to POST back (extract-code form). */
  formAction?: boolean
}

/** CSP + hardening headers for a server-rendered public page. */
export function pageHeaders(
  nonce: string,
  security: PageSecurity = {}
): Headers {
  const csp = [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    `style-src 'nonce-${nonce}'`,
    "img-src 'self' data:",
    `form-action ${security.formAction ? "'self'" : "'none'"}`,
    "base-uri 'none'",
    "frame-ancestors 'none'",
    ...(security.directives ?? []),
  ].join("; ")
  return new Headers({
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Security-Policy": csp,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
  })
}

export function htmlResponse(
  html: string,
  status: number,
  headers: Headers
): Response {
  return new Response(html, { status, headers })
}

/* ------------------------------------------------------------------------------------------ */
/* Formatting (servers do not know the visitor's time zone, so times are UTC).                */

export function formatPageSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return ""
  const units = ["B", "KB", "MB", "GB", "TB"]
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${unit === 0 ? Math.round(value) : value.toFixed(value >= 100 ? 0 : 1)} ${units[unit]}`
}

export function formatPageDate(iso: string | null | undefined): string {
  if (!iso) return ""
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ""
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`
}

export type FileTone =
  "folder" | "image" | "video" | "audio" | "pdf" | "text" | "archive" | "other"

/** Visual kind for a content type (landing hero tile). */
export function toneFor(contentType: string, isDir = false): FileTone {
  if (isDir) return "folder"
  const type = contentType.split(";")[0]!.trim().toLowerCase()
  if (type.startsWith("image/")) return "image"
  if (type.startsWith("video/")) return "video"
  if (type.startsWith("audio/")) return "audio"
  if (type === "application/pdf") return "pdf"
  if (type.startsWith("text/") || type === "application/json") return "text"
  if (/zip|gzip|x-tar|x-7z|rar|compressed/.test(type)) return "archive"
  return "other"
}

const TONE_ICONS: Record<Exclude<FileTone, "folder">, IconName> = {
  image: "image",
  video: "video",
  audio: "audio",
  pdf: "pdf",
  text: "text",
  archive: "archive",
  other: "file",
}

/** Hero tile markup for a file kind. */
export function toneTile(tone: FileTone): string {
  if (tone === "folder")
    return `<div class="tile tone-folder">${FOLDER_GLYPH}</div>`
  return `<div class="tile tone-${tone}">${icon(TONE_ICONS[tone])}</div>`
}
