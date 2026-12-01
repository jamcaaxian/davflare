/**
 * Public share pages: the landing page (`GET /share/{token}`) and the extract-code form.
 * Zero JavaScript except the text "copy" button (nonce'd). Previews (`<img>`, `<video>`,
 * `<audio>`, `<iframe>`) load `?raw=1` from the same share, which keeps its own hardening.
 */
import { escapeHtml } from "../core/security"
import {
  formatPageDate,
  formatPageSize,
  htmlResponse,
  icon,
  newNonce,
  pageHeaders,
  renderPage,
  toneFor,
  toneTile,
  type PageLang,
} from "./shell"

const TEXT = {
  zh: {
    title: "文件分享",
    download: "下载",
    downloadZip: "下载 zip",
    preview: "预览",
    copy: "复制全文",
    copied: "已复制",
    truncated: "内容较长，这里只显示开头部分；完整内容请下载。",
    size: "大小",
    sharedAt: "分享时间",
    expiresAt: "有效期至",
    folderBadge: "文件夹（zip 下载）",
    never: "永久有效",
    expiresIn: (n: number, unit: "d" | "h" | "m") =>
      `${n} ${unit === "d" ? "天" : unit === "h" ? "小时" : "分钟"}后失效`,
    formTitle: "需要提取码",
    formHint: "这个分享受提取码保护，请输入分享者提供的提取码。",
    formLabel: "提取码",
    formPlaceholder: "输入提取码",
    formSubmit: "查看文件",
    incorrect: "提取码不正确",
    tooMany: "尝试次数过多，请稍后再试。",
    footer: "通过 Davflare 私密分享",
    types: {
      image: "图片",
      video: "视频",
      audio: "音频",
      pdf: "PDF 文档",
      text: "文本文件",
      archive: "压缩包",
      json: "JSON 文件",
      other: "文件",
    },
  },
  en: {
    title: "Shared file",
    download: "Download",
    downloadZip: "Download zip",
    preview: "Preview",
    copy: "Copy all",
    copied: "Copied",
    truncated:
      "This is the beginning of a long text — download the file for all of it.",
    size: "Size",
    sharedAt: "Shared",
    expiresAt: "Expires",
    folderBadge: "Folder (zip download)",
    never: "Never expires",
    expiresIn: (n: number, unit: "d" | "h" | "m") =>
      `Expires in ${n} ${unit === "d" ? (n === 1 ? "day" : "days") : unit === "h" ? (n === 1 ? "hour" : "hours") : n === 1 ? "minute" : "minutes"}`,
    formTitle: "Extract code required",
    formHint: "This share is protected. Enter the extract code you were given.",
    formLabel: "Extract code",
    formPlaceholder: "Enter the extract code",
    formSubmit: "View file",
    incorrect: "Incorrect extract code",
    tooMany: "Too many attempts. Try again in a minute.",
    footer: "Shared privately with Davflare",
    types: {
      image: "Image",
      video: "Video",
      audio: "Audio",
      pdf: "PDF document",
      text: "Text file",
      archive: "Archive",
      json: "JSON file",
      other: "File",
    },
  },
} as const

function typeLabel(contentType: string, lang: PageLang): string {
  const type = contentType.split(";")[0]!.trim().toLowerCase()
  const types = TEXT[lang].types
  if (type === "application/json") return types.json
  const tone = toneFor(type)
  return tone === "folder" ? types.other : types[tone]
}

function expiryLabel(
  expiresAt: string | null,
  lang: PageLang,
  now = Date.now()
): string {
  const t = TEXT[lang]
  if (!expiresAt) return t.never
  const ms = Date.parse(expiresAt) - now
  if (!Number.isFinite(ms)) return t.never
  const minutes = Math.max(1, Math.round(ms / 60_000))
  if (minutes < 60) return t.expiresIn(minutes, "m")
  const hours = Math.round(minutes / 60)
  if (hours < 48) return t.expiresIn(hours, "h")
  return t.expiresIn(Math.round(hours / 24), "d")
}

export type PreviewKind = "image" | "video" | "audio" | "embed"

/** text/plain (any charset) gets the inline monospace preview instead of an iframe. */
export function isPlainText(contentType: string): boolean {
  return contentType.split(";")[0]!.trim().toLowerCase() === "text/plain"
}

export function previewKind(contentType: string): PreviewKind | null {
  const type = contentType.split(";")[0]!.trim().toLowerCase()
  if (type === "image/svg+xml") return "image"
  if (type.startsWith("image/")) return "image"
  if (type.startsWith("video/")) return "video"
  if (type.startsWith("audio/")) return "audio"
  if (isPlainText(type)) return null
  if (type === "application/pdf" || type.startsWith("text/")) return "embed"
  return null
}

function previewMarkup(
  kind: PreviewKind,
  href: string,
  name: string,
  lang: PageLang
): string {
  const src = escapeHtml(href)
  switch (kind) {
    case "image":
      return `<img src="${src}" alt="${escapeHtml(name)}" decoding="async">`
    case "video":
      return `<video src="${src}" controls playsinline preload="metadata"></video>`
    case "audio":
      return `<audio src="${src}" controls preload="metadata"></audio>`
    case "embed":
      return `<iframe src="${src}" title="${escapeHtml(TEXT[lang].preview)}" loading="lazy"></iframe>`
  }
}

const COPY_SCRIPT = `(function(){var b=document.getElementById("copy"),p=document.getElementById("text");if(!b||!p)return;var l=b.querySelector("span"),o=l.textContent,d=b.getAttribute("data-done");function ok(){l.textContent=d;setTimeout(function(){l.textContent=o},1500)}function f(){var r=document.createRange();r.selectNodeContents(p);var s=getSelection();s.removeAllRanges();s.addRange(r);try{document.execCommand("copy");ok()}catch(e){}s.removeAllRanges()}b.addEventListener("click",function(){var t=p.textContent||"";if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).then(ok,f)}else{f()}})})();`

export interface LandingOptions {
  lang: PageLang
  name: string
  isDir: boolean
  contentType: string
  size: number | null
  createdAt: string | null
  expiresAt: string | null
  downloadHref: string
  previewHref: string
  /** Decoded text for text/plain shares (already capped). */
  textBody?: string | null
  textTruncated?: boolean
}

export function renderShareLanding(
  options: LandingOptions,
  extraHeaders?: HeadersInit
): Response {
  const t = TEXT[options.lang]
  const nonce = newNonce()
  const tone = toneFor(options.contentType, options.isDir)
  const kind = options.isDir ? null : previewKind(options.contentType)
  const isText = typeof options.textBody === "string"

  const subParts = [
    options.isDir ? null : typeLabel(options.contentType, options.lang),
    options.size !== null ? formatPageSize(options.size) : null,
  ].filter(Boolean) as string[]

  const badges = [
    options.isDir
      ? `<span class="badge">${escapeHtml(t.folderBadge)}</span>`
      : "",
    `<span class="badge muted">${icon("clock")}${escapeHtml(expiryLabel(options.expiresAt, options.lang))}</span>`,
  ].join("")

  const preview = isText
    ? `<pre class="text" id="text">${escapeHtml(options.textBody!)}</pre>${
        options.textTruncated
          ? `<p class="hint">${escapeHtml(t.truncated)}</p>`
          : ""
      }`
    : kind && options.previewHref
      ? `<div class="preview">${previewMarkup(kind, options.previewHref, options.name, options.lang)}</div>`
      : ""

  const meta = [
    options.createdAt
      ? `<dt>${escapeHtml(t.sharedAt)}</dt><dd>${escapeHtml(formatPageDate(options.createdAt))}</dd>`
      : "",
    options.expiresAt
      ? `<dt>${escapeHtml(t.expiresAt)}</dt><dd>${escapeHtml(formatPageDate(options.expiresAt))}</dd>`
      : "",
  ].join("")

  const download = `<a class="btn btn-primary" href="${escapeHtml(options.downloadHref)}" download>${icon("download")}<span>${escapeHtml(
    options.isDir ? t.downloadZip : t.download
  )}</span></a>`
  const copy = isText
    ? `<button type="button" class="btn btn-secondary" id="copy" data-done="${escapeHtml(t.copied)}">${icon("copy")}<span>${escapeHtml(t.copy)}</span></button>`
    : ""

  const body = `<article class="card">
<div class="hero">${toneTile(tone)}<div class="title"><h1>${escapeHtml(options.name)}</h1>${
    subParts.length
      ? `<p class="sub">${subParts.map(escapeHtml).join('<span class="dot">·</span>')}</p>`
      : ""
  }</div></div>
<div class="badges">${badges}</div>
${preview}
${meta ? `<dl class="meta">${meta}</dl>` : ""}
<div class="actions">${copy}${download}</div>
</article>`

  const html = renderPage({
    lang: options.lang,
    title: options.name,
    body,
    nonce,
    wide: isText || kind === "embed" || kind === "video",
    script: isText ? COPY_SCRIPT : undefined,
    footer: `${icon("shield")}<span>${escapeHtml(t.footer)}</span>`,
  })
  const headers = pageHeaders(nonce, {
    directives: ["media-src 'self'", "frame-src 'self'"],
  })
  if (extraHeaders)
    new Headers(extraHeaders).forEach((value, name) =>
      headers.append(name, value)
    )
  return htmlResponse(html, 200, headers)
}

export function renderExtractForm(
  lang: PageLang,
  action: string,
  state: "initial" | "incorrect" | "limited"
): Response {
  const t = TEXT[lang]
  const nonce = newNonce()
  const message =
    state === "incorrect"
      ? `<p class="error" role="alert">${icon("alert")}<span>${escapeHtml(t.incorrect)}</span></p>`
      : state === "limited"
        ? `<p class="error" role="alert">${icon("alert")}<span>${escapeHtml(t.tooMany)}</span></p>`
        : ""
  const body = `<form class="card center" method="post" action="${escapeHtml(action)}">
<div class="tile brand-tile">${icon("lock")}</div>
<h1>${escapeHtml(t.formTitle)}</h1>
<p class="lead">${escapeHtml(t.formHint)}</p>
<div class="field"><label class="sr-only" for="code">${escapeHtml(t.formLabel)}</label><input id="code" name="code" type="text" maxlength="32" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${escapeHtml(
    t.formPlaceholder
  )}" required autofocus></div>
${message}
<div class="actions"><button class="btn btn-primary" type="submit"><span>${escapeHtml(t.formSubmit)}</span>${icon("arrow")}</button></div>
</form>`
  const html = renderPage({
    lang,
    title: t.formTitle,
    body,
    nonce,
    footer: `${icon("shield")}<span>${escapeHtml(t.footer)}</span>`,
  })
  const status = state === "initial" ? 200 : state === "limited" ? 429 : 403
  return htmlResponse(html, status, pageHeaders(nonce, { formAction: true }))
}
