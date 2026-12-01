/**
 * Server-rendered pages for generated sites. Everything user-provided is escaped; the only script
 * is the album lightbox (data passed as inert JSON). Shared chrome: shared/sites/html.ts.
 */
import type { SiteLang } from "@shared/api/sites"
import {
  escapeHtml,
  hero,
  hrefFor,
  icon,
  iconForName,
  safeJson,
  siteShell,
  siteTime,
} from "@shared/sites/html"
import { label } from "@shared/sites/labels"
import { formatSiteBytes, isAudioName } from "@shared/sites/rules"

const footer = (lang: SiteLang) => label(lang, "footer")

/* ---------------------------------------------------------------------------------------------- */
/* Nav                                                                                            */

export interface NavGroup {
  name: string
  links: { title: string; href: string }[]
}

export function isSafeNavHref(href: string): boolean {
  const trimmed = href.trim()
  // eslint-disable-next-line no-control-regex -- control characters make a link unsafe
  if (!trimmed || /[\u0000-\u001f\s]/.test(trimmed)) return false
  try {
    const url = new URL(trimmed)
    return url.protocol === "http:" || url.protocol === "https:"
  } catch {
    return false
  }
}

function hostOf(href: string): string {
  try {
    return new URL(href).host
  } catch {
    return ""
  }
}

export function renderNavPage(options: {
  lang: SiteLang
  title: string
  groups: NavGroup[]
}): string {
  const { lang } = options
  const count = options.groups.reduce(
    (sum, group) => sum + group.links.length,
    0
  )
  const groups = options.groups
    .filter((group) => group.links.length > 0)
    .map((group) => {
      const links = group.links
        .map((link) => {
          const title = link.title || link.href
          const initial = escapeHtml(
            Array.from(title.trim())[0]?.toUpperCase() ?? "•"
          )
          const safe = isSafeNavHref(link.href)
          const sub = safe
            ? `<span class="sub">${escapeHtml(hostOf(link.href))}</span>`
            : ""
          const inner = `<span class="avatar">${initial}</span><span class="body"><span class="name">${escapeHtml(title)}</span>${sub}</span>`
          if (!safe) return `<li><span class="row dead">${inner}</span></li>`
          return `<li><a class="row" href="${escapeHtml(link.href.trim())}" target="_blank" rel="noopener noreferrer">${inner}${icon("external", "i muted")}</a></li>`
        })
        .join("")
      return `<section class="group"><h2>${escapeHtml(group.name)}</h2><ul class="rows">${links}</ul></section>`
    })
    .join("")
  const body = `${hero({
    eyebrow: { icon: "compass", text: label(lang, "nav") },
    title: options.title,
    meta: escapeHtml(label(lang, "navCount", { count })),
  })}
${groups ? `<div class="grid-groups">${groups}</div>` : `<div class="card"><p class="empty">${escapeHtml(label(lang, "navEmpty"))}</p></div>`}`
  return siteShell({
    lang,
    title: options.title,
    body,
    css: ".i.muted{color:var(--muted);width:15px;height:15px}",
    footer: footer(lang),
  })
}

/* ---------------------------------------------------------------------------------------------- */
/* Album — justified rows in pure CSS (flex-grow ∝ aspect ratio) + a ~2 KB lightbox               */

export interface AlbumPhoto {
  /** Caption (original file name without the extension). */
  name: string
  /** Web rendition shown in the lightbox (site-relative, already URL-encoded). */
  src: string
  /** Grid thumbnail (site-relative, already URL-encoded). */
  thumb: string
  w: number
  h: number
  /** Original file, when published (site-relative, already URL-encoded). */
  original?: string
  /** ISO date taken, when known. */
  taken?: string
}

const ALBUM_CSS = `
.gallery{display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;list-style:none}
.gallery::after{content:"";flex-grow:1000000}
.tile{position:relative;margin:0;flex-basis:calc(var(--ar) * 230px);flex-grow:calc(var(--ar) * 100);min-width:0}
.tile>i{display:block;padding-bottom:calc(100% / var(--ar))}
.tile a{position:absolute;inset:0;display:block;overflow:hidden;border-radius:14px;background:var(--raised);
box-shadow:inset 0 0 0 1px var(--line);outline-offset:3px}
.tile img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .45s cubic-bezier(.2,.8,.2,1),opacity .3s ease}
@media (hover:hover){.tile a:hover img{transform:scale(1.035)}}
@media (max-width:640px){.gallery{gap:4px}.tile{flex-basis:calc(var(--ar) * 120px)}.tile a{border-radius:8px}}
.lb{position:fixed;inset:0;z-index:10;display:flex;align-items:center;justify-content:center;background:rgba(8,8,8,.94);
opacity:0;pointer-events:none;transition:opacity .2s ease;touch-action:pan-y}
.lb.on{opacity:1;pointer-events:auto}
.lb img{max-width:calc(100vw - 32px);max-height:calc(100vh - 140px);border-radius:10px;box-shadow:0 30px 80px -20px rgba(0,0,0,.8);
transition:opacity .2s ease;user-select:none;-webkit-user-drag:none}
.lb .cap{position:absolute;left:0;right:0;bottom:max(18px,env(safe-area-inset-bottom));display:flex;justify-content:center;gap:14px;align-items:center;
color:rgba(255,255,255,.82);font-size:13.5px;font-variant-numeric:tabular-nums;padding:0 16px;text-align:center}
.lb .cap a{color:#fff;font-weight:600;text-decoration:none;padding:6px 12px;border-radius:999px;background:rgba(255,255,255,.12)}
.lb button{position:absolute;display:grid;place-items:center;width:44px;height:44px;border:0;border-radius:999px;cursor:pointer;
background:rgba(255,255,255,.1);color:#fff;transition:background .15s ease}
.lb button:hover{background:rgba(255,255,255,.2)}
.lb .prev{left:max(14px,env(safe-area-inset-left))}.lb .next{right:max(14px,env(safe-area-inset-right))}
.lb .close{top:max(14px,env(safe-area-inset-top));right:max(14px,env(safe-area-inset-right))}
@media (max-width:640px){.lb .prev,.lb .next{display:none}}
`

const ALBUM_SCRIPT = `(function(){var d=document,items=[];try{items=JSON.parse(d.getElementById("album-data").textContent||"[]")}catch(e){}
var lb=d.getElementById("lb"),img=d.getElementById("lb-img"),cap=d.getElementById("lb-cap"),dl=d.getElementById("lb-dl"),i=0,x0=null,last=null;
if(!lb||!items.length)return;
function pre(n){var it=items[(n+items.length)%items.length];if(it){var p=new Image();p.src=it.src}}
function show(n){i=(n+items.length)%items.length;var it=items[i];img.src=it.src;img.alt=it.name;cap.textContent=it.name+"  "+(i+1)+" / "+items.length;
if(dl){if(it.original){dl.href=it.original;dl.hidden=false}else{dl.hidden=true}}lb.classList.add("on");lb.setAttribute("aria-hidden","false");pre(i+1);pre(i-1)}
function hide(){lb.classList.remove("on");lb.setAttribute("aria-hidden","true");if(last)last.focus()}
d.querySelectorAll("[data-i]").forEach(function(a){a.addEventListener("click",function(e){if(e.metaKey||e.ctrlKey||e.shiftKey)return;e.preventDefault();last=a;show(+a.getAttribute("data-i"))})});
d.getElementById("lb-prev").onclick=function(){show(i-1)};d.getElementById("lb-next").onclick=function(){show(i+1)};d.getElementById("lb-close").onclick=hide;
lb.addEventListener("click",function(e){if(e.target===lb)hide()});
d.addEventListener("keydown",function(e){if(!lb.classList.contains("on"))return;if(e.key==="ArrowLeft")show(i-1);else if(e.key==="ArrowRight")show(i+1);else if(e.key==="Escape")hide()});
lb.addEventListener("touchstart",function(e){x0=e.touches[0].clientX},{passive:true});
lb.addEventListener("touchend",function(e){if(x0===null)return;var dx=e.changedTouches[0].clientX-x0;x0=null;if(Math.abs(dx)>50)show(dx<0?i+1:i-1)})})();`

export function renderAlbumPage(options: {
  lang: SiteLang
  title: string
  photos: AlbumPhoto[]
}): string {
  const { lang, photos } = options
  const tiles = photos
    .map((photo, index) => {
      const ar = Math.min(
        4,
        Math.max(0.25, photo.w > 0 && photo.h > 0 ? photo.w / photo.h : 1.5)
      ).toFixed(4)
      const loading = index < 12 ? "eager" : "lazy"
      return `<li class="tile" style="--ar:${ar}"><i></i><a href="${escapeHtml(photo.src)}" data-i="${index}"><img src="${escapeHtml(photo.thumb)}" alt="${escapeHtml(photo.name)}" loading="${loading}" decoding="async" width="${Math.round(Number(ar) * 300)}" height="300"></a></li>`
    })
    .join("")
  const data = safeJson(
    photos.map((photo) => ({
      src: photo.src,
      name: photo.name,
      original: photo.original ?? null,
    }))
  )
  const dates = photos
    .map((photo) => photo.taken)
    .filter((value): value is string => Boolean(value))
    .sort()
  const range = dates.length ? siteTime(dates[0]) : null
  const end = dates.length > 1 ? siteTime(dates[dates.length - 1]) : null
  const when = range
    ? ` · ${escapeHtml(end && end.text !== range.text ? `${range.text} – ${end.text}` : range.text)}`
    : ""
  const body = `${hero({
    eyebrow: { icon: "image", text: label(lang, "album") },
    title: options.title,
    meta: `${escapeHtml(label(lang, "albumCount", { count: photos.length }))}${when}`,
  })}
${tiles ? `<ul class="gallery">${tiles}</ul>` : `<div class="card"><p class="empty">${escapeHtml(label(lang, "albumEmpty"))}</p></div>`}
<div id="lb" class="lb" role="dialog" aria-modal="true" aria-hidden="true">
<img id="lb-img" alt="">
<button type="button" class="prev" id="lb-prev" aria-label="${escapeHtml(label(lang, "albumPrev"))}">${icon("left")}</button>
<button type="button" class="next" id="lb-next" aria-label="${escapeHtml(label(lang, "albumNext"))}">${icon("right")}</button>
<button type="button" class="close" id="lb-close" aria-label="${escapeHtml(label(lang, "albumClose"))}">${icon("close")}</button>
<p class="cap"><span id="lb-cap"></span><a id="lb-dl" hidden download>${escapeHtml(label(lang, "albumOriginal"))}</a></p>
</div>`
  return siteShell({
    lang,
    title: options.title,
    body,
    css: ALBUM_CSS,
    wide: true,
    footer: footer(lang),
    script: `<script type="application/json" id="album-data">${data}</script>\n<script>${ALBUM_SCRIPT}</script>`,
  })
}

/* ---------------------------------------------------------------------------------------------- */
/* Shared directory (dir), downloads, podcast, bookshelf                                           */

export interface ListedFile {
  /** File name inside the site (also the link target). */
  name: string
  size: number
  uploaded: string
}

function fileRow(file: ListedFile, lang: SiteLang, extra = ""): string {
  const time = siteTime(file.uploaded)
  const sub = `${escapeHtml(formatSiteBytes(file.size))}${time ? ` · <time datetime="${escapeHtml(time.iso)}">${escapeHtml(time.text)}</time>` : ""}`
  const href = hrefFor(file.name)
  const name = escapeHtml(file.name)
  return `<li class="row"><span class="badge">${icon(iconForName(file.name))}</span><span class="body"><a class="name" href="${href}" download="${name}">${name}</a><span class="sub">${sub}</span>${extra}</span><a class="pill ghost" href="${href}" download="${name}">${icon("download")}${escapeHtml(label(lang, "download"))}</a></li>`
}

const LIST_CSS = `.row a.name{text-decoration:none}.row a.name:hover{text-decoration:underline;text-underline-offset:3px}
@media (max-width:560px){.row .pill{padding:8px;}.row .pill:not(:only-child){font-size:0;gap:0}}`

export function renderDirPage(options: {
  lang: SiteLang
  title: string
  files: ListedFile[]
  subdirs?: number
}): string {
  const { lang, files } = options
  const total = files.reduce(
    (sum, file) => sum + (Number.isFinite(file.size) ? file.size : 0),
    0
  )
  const subdirs = Math.max(0, Math.floor(options.subdirs ?? 0))
  const body = `${hero({
    eyebrow: { icon: "folder", text: label(lang, "dir") },
    title: options.title,
    meta: escapeHtml(
      label(lang, "dirCount", {
        count: files.length,
        size: formatSiteBytes(total),
      })
    ),
  })}
<section class="card">${
    files.length
      ? `<ul class="rows">${files.map((file) => fileRow(file, lang)).join("")}</ul>`
      : `<p class="empty">${escapeHtml(label(lang, "dirEmpty"))}</p>`
  }</section>
${subdirs > 0 ? `<p class="note">${escapeHtml(label(lang, "dirSubdirs", { count: subdirs }))}</p>` : ""}`
  return siteShell({
    lang,
    title: options.title,
    body,
    css: LIST_CSS,
    footer: footer(lang),
  })
}

export interface DownloadAsset extends ListedFile {
  sha256: string
}

export function renderDownloadsPage(options: {
  lang: SiteLang
  title: string
  files: DownloadAsset[]
  notesHtml?: string | null
}): string {
  const { lang, files } = options
  const total = files.reduce(
    (sum, file) => sum + (Number.isFinite(file.size) ? file.size : 0),
    0
  )
  const rows = files
    .map((file) =>
      fileRow(
        file,
        lang,
        `<details class="hash"><summary>${escapeHtml(label(lang, "sha256"))}</summary><code>${escapeHtml(file.sha256)}</code></details>`
      )
    )
    .join("")
  const notes = options.notesHtml?.trim()
    ? `<section class="card notes"><h2>${escapeHtml(label(lang, "downloadsNotes"))}</h2><div class="md">${options.notesHtml}</div></section>`
    : ""
  const body = `${hero({
    eyebrow: { icon: "download", text: label(lang, "downloads") },
    title: options.title,
    meta: escapeHtml(
      label(lang, "downloadsCount", {
        count: files.length,
        size: formatSiteBytes(total),
      })
    ),
  })}
<section class="card">${rows ? `<ul class="rows">${rows}</ul>` : `<p class="empty">${escapeHtml(label(lang, "downloadsEmpty"))}</p>`}</section>
${notes}`
  const css = `${LIST_CSS}.notes{padding:24px clamp(20px,4vw,36px)}.notes h2{margin:0 0 14px;font-size:1.15rem;letter-spacing:-.01em}`
  return siteShell({
    lang,
    title: options.title,
    body,
    css,
    footer: footer(lang),
  })
}

export interface PodcastEpisode extends ListedFile {
  contentType: string
  /** Absolute or relative media URL. */
  url: string
}

const PODCAST_CSS = `.ep{display:flex;flex-direction:column;gap:10px;padding:16px;border-radius:18px}
.ep+.ep{border-top:1px solid var(--line);border-radius:0}
.ep .top{display:flex;align-items:center;gap:14px;min-width:0}
.ep audio{width:100%;height:40px}
.ep video{width:100%;max-height:360px;border-radius:14px;background:#000}`

export function renderPodcastPage(options: {
  lang: SiteLang
  title: string
  description?: string
  feedHref: string
  episodes: PodcastEpisode[]
}): string {
  const { lang, episodes } = options
  const items = episodes
    .map((ep, index) => {
      const time = siteTime(ep.uploaded)
      const href = escapeHtml(ep.url)
      const title = escapeHtml(ep.name.replace(/\.[^.]+$/, "") || ep.name)
      const player = isAudioName(ep.name)
        ? `<audio controls preload="none" src="${href}"></audio>`
        : `<video controls preload="none" playsinline src="${href}"></video>`
      return `<li class="ep"><div class="top"><span class="badge brand">${String(episodes.length - index).padStart(2, "0")}</span><span class="body"><span class="name">${title}</span><span class="sub">${escapeHtml(formatSiteBytes(ep.size))}${time ? ` · <time datetime="${escapeHtml(time.iso)}">${escapeHtml(time.text)}</time>` : ""}</span></span><a class="pill ghost" href="${href}" download>${icon("download")}${escapeHtml(label(lang, "download"))}</a></div>${player}</li>`
    })
    .join("")
  const description = options.description?.trim()
    ? `${escapeHtml(options.description.trim())} · `
    : ""
  const body = `${hero({
    eyebrow: { icon: "rss", text: label(lang, "podcast") },
    title: options.title,
    meta: `${description}${escapeHtml(label(lang, "podcastCount", { count: episodes.length }))} · <a href="${escapeHtml(options.feedHref)}">${escapeHtml(label(lang, "podcastFeed"))}</a>`,
  })}
<section class="card">${items ? `<ol class="rows">${items}</ol>` : `<p class="empty">${escapeHtml(label(lang, "podcastEmpty"))}</p>`}</section>
<p class="note">${escapeHtml(label(lang, "podcastFeedHint"))}</p>`
  return siteShell({
    lang,
    title: options.title,
    body,
    css: PODCAST_CSS,
    footer: footer(lang),
    head: `<link rel="alternate" type="application/rss+xml" title="${escapeHtml(options.title)}" href="${escapeHtml(options.feedHref)}">\n`,
  })
}

export interface BookshelfBook extends ListedFile {
  /** Site-relative cover image (URL-encoded) or null. */
  cover: string | null
}

const SHELF_CSS = `.shelf{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:28px 22px;padding:16px}
.book{display:flex;flex-direction:column;gap:10px;min-width:0;text-decoration:none}
.cover{position:relative;aspect-ratio:2/3;border-radius:6px 12px 12px 6px;overflow:hidden;background:linear-gradient(160deg,var(--brand-soft),var(--raised));
box-shadow:var(--shadow-lift);transition:transform .3s cubic-bezier(.2,.8,.2,1)}
.cover::before{content:"";position:absolute;inset:0 auto 0 0;width:7px;background:linear-gradient(90deg,rgba(0,0,0,.18),transparent)}
.cover img{width:100%;height:100%;object-fit:cover;display:block}
.cover .ph{position:absolute;inset:0;display:flex;align-items:flex-end;padding:14px 12px 14px 16px;font-weight:650;font-size:14px;line-height:1.3;
color:var(--brand-ink);word-break:break-word}
@media (hover:hover){.book:hover .cover{transform:translateY(-4px) rotate(-.6deg)}}
.book .t{font-weight:550;font-size:14px;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.book .s{color:var(--muted);font-size:12.5px;font-variant-numeric:tabular-nums}`

export function renderBookshelfPage(options: {
  lang: SiteLang
  title: string
  books: BookshelfBook[]
}): string {
  const { lang, books } = options
  const total = books.reduce(
    (sum, book) => sum + (Number.isFinite(book.size) ? book.size : 0),
    0
  )
  const cards = books
    .map((book) => {
      const title = escapeHtml(book.name.replace(/\.[^.]+$/, "") || book.name)
      const cover = book.cover
        ? `<img src="${escapeHtml(book.cover)}" alt="" loading="lazy" decoding="async">`
        : `<span class="ph">${title}</span>`
      return `<a class="book" href="${hrefFor(book.name)}" target="_blank" rel="noopener noreferrer"><span class="cover">${cover}</span><span class="t">${title}</span><span class="s">${escapeHtml(formatSiteBytes(book.size))} · ${escapeHtml(label(lang, "open"))}</span></a>`
    })
    .join("")
  const body = `${hero({
    eyebrow: { icon: "book", text: label(lang, "bookshelf") },
    title: options.title,
    meta: escapeHtml(
      label(lang, "bookshelfCount", {
        count: books.length,
        size: formatSiteBytes(total),
      })
    ),
  })}
<section class="card">${cards ? `<div class="shelf">${cards}</div>` : `<p class="empty">${escapeHtml(label(lang, "bookshelfEmpty"))}</p>`}</section>`
  return siteShell({
    lang,
    title: options.title,
    body,
    css: SHELF_CSS,
    wide: true,
    footer: footer(lang),
  })
}

/* ---------------------------------------------------------------------------------------------- */
/* Status pages (404, password prompt) — bilingual because the visitor's language is unknown      */

export function renderStatusPage(kind: "notFound" | "locked"): string {
  const zhTitle = label(
    "zh",
    kind === "notFound" ? "notFoundTitle" : "lockedTitle"
  )
  const enTitle = label(
    "en",
    kind === "notFound" ? "notFoundTitle" : "lockedTitle"
  )
  const zhBody = label(
    "zh",
    kind === "notFound" ? "notFoundBody" : "lockedBody"
  )
  const enBody = label(
    "en",
    kind === "notFound" ? "notFoundBody" : "lockedBody"
  )
  const body = `<section class="card status"><span class="badge brand">${icon(kind === "notFound" ? "compass" : "lock")}</span>
<h1>${escapeHtml(enTitle)}</h1><p>${escapeHtml(enBody)}</p><p lang="zh-CN" class="zh">${escapeHtml(zhTitle)} · ${escapeHtml(zhBody)}</p></section>`
  const css = `.status{max-width:440px;margin:12vh auto 0;padding:36px 32px;text-align:center}
.status .badge{margin:0 auto 18px;width:52px;height:52px;border-radius:16px}.status .badge .i{width:24px;height:24px}
.status h1{font-size:1.6rem}.status p{margin:12px 0 0;color:var(--muted)}.status .zh{font-size:13.5px}`
  return siteShell({
    lang: "en",
    title: enTitle,
    body,
    css,
    footer: "Davflare",
  })
}
