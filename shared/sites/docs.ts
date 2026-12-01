/**
 * Docs site pages. Markdown is rendered in the browser (markdown-it with raw HTML disabled), so the
 * page chrome lives here and is shared with the Worker's other generated pages. `bodyHtml` is
 * embedded as-is; every other value is escaped.
 */
import type { SiteLang } from "../api/sites"
import { escapeHtml, hero, icon, siteShell } from "./html"
import { label } from "./labels"

export interface DocsNavItem {
  /** Page file name (`intro.html`). */
  href: string
  title: string
  /** Original Markdown file name, shown when it differs from the title. */
  file?: string
}

const DOCS_CSS = `
.docs{display:grid;grid-template-columns:240px minmax(0,1fr);gap:28px;align-items:start}
.toc{position:sticky;top:20px;max-height:calc(100vh - 40px);overflow:auto;padding:14px 8px;border-radius:var(--radius);
background:var(--surface);box-shadow:var(--shadow)}
.toc .home{display:flex;align-items:center;gap:8px;padding:8px 12px 12px;margin-bottom:6px;border-bottom:1px solid var(--line);
font-weight:650;text-decoration:none;letter-spacing:-.01em}
.toc .home .i{color:var(--brand)}
.toc ol{list-style:none;margin:0;padding:0}
.toc a.page{display:block;padding:7px 12px;border-radius:12px;font-size:14px;color:var(--ink-2);text-decoration:none}
.toc a.page:hover{background:var(--hover)}
.toc a.page[aria-current="page"]{background:var(--brand-soft);color:var(--brand-ink);font-weight:600}
.doc{background:var(--surface);border-radius:var(--radius);box-shadow:var(--shadow);padding:clamp(22px,4vw,48px)}
.doc-list{list-style:none;margin:8px 0 0;padding:0}
.doc-list a{display:flex;flex-direction:column;padding:12px 14px;border-radius:14px;text-decoration:none}
.doc-list a:hover{background:var(--hover)}
.doc-list strong{font-weight:600}
.doc-list small{color:var(--muted);font-size:12.5px}
@media (max-width:820px){.docs{grid-template-columns:1fr}.toc{position:static;max-height:none}}
`

function toc(
  lang: SiteLang,
  siteTitle: string,
  nav: DocsNavItem[],
  current: string | null
): string {
  const items = nav
    .map((item) => {
      const currentAttr = item.href === current ? ' aria-current="page"' : ""
      return `<li><a class="page" href="${escapeHtml(encodeURIComponent(item.href))}"${currentAttr}>${escapeHtml(item.title)}</a></li>`
    })
    .join("")
  const homeCurrent = current === null ? ' aria-current="page"' : ""
  return `<nav class="toc" aria-label="${escapeHtml(label(lang, "docsToc"))}"><a class="home" href="index.html"${homeCurrent}>${icon("book")}${escapeHtml(siteTitle)}</a><ol>${items}</ol></nav>`
}

export function renderDocsPage(options: {
  lang: SiteLang
  siteTitle: string
  pageTitle: string
  nav: DocsNavItem[]
  current: string
  bodyHtml: string
}): string {
  const body = `<div class="docs">
${toc(options.lang, options.siteTitle, options.nav, options.current)}
<article class="doc"><div class="md">${options.bodyHtml}</div></article>
</div>`
  return siteShell({
    lang: options.lang,
    title: `${options.pageTitle} · ${options.siteTitle}`,
    body,
    css: DOCS_CSS,
    wide: true,
    footer: label(options.lang, "footer"),
  })
}

export function renderDocsIndex(options: {
  lang: SiteLang
  siteTitle: string
  nav: DocsNavItem[]
}): string {
  const { lang } = options
  const list = options.nav.length
    ? `<ol class="doc-list">${options.nav
        .map((item) => {
          const file =
            item.file && item.file !== item.title
              ? `<small>${escapeHtml(item.file)}</small>`
              : ""
          return `<li><a href="${escapeHtml(encodeURIComponent(item.href))}"><strong>${escapeHtml(item.title)}</strong>${file}</a></li>`
        })
        .join("")}</ol>`
    : `<p class="empty">${escapeHtml(label(lang, "docsEmpty"))}</p>`
  const body = `<div class="docs">
${toc(lang, options.siteTitle, options.nav, null)}
<section class="doc">${hero({
    eyebrow: { icon: "book", text: label(lang, "docs") },
    title: options.siteTitle,
    meta: escapeHtml(label(lang, "docsCount", { count: options.nav.length })),
  })}${list}</section>
</div>`
  return siteShell({
    lang,
    title: options.siteTitle,
    body,
    css: DOCS_CSS,
    wide: true,
    footer: label(lang, "footer"),
  })
}
