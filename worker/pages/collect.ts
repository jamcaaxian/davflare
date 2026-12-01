/**
 * The anonymous upload page of a file request link (`/collect/{token}`) and its message pages.
 * One nonce'd script drives the uploads: files start as soon as they are picked or dropped
 * (anywhere on the page), three at a time, each create → part × N (10 MiB, XHR for byte-level
 * progress, retried on network/busy/rate limits) → complete, and abort on failure.
 */
import { COLLECT_PART_SIZE } from "@shared/api/collect"
import { escapeHtml, safeJsonForScript } from "../core/security"
import { collectRemaining, type CollectRecord } from "../services/collect"
import {
  formatPageDate,
  formatPageSize,
  htmlResponse,
  icon,
  newNonce,
  pageHeaders,
  renderPage,
  type PageLang,
} from "./shell"

const TEXT = {
  zh: {
    badge: "文件收集",
    title: "上传文件",
    intro:
      "你上传的文件只会交给这个链接的创建者。你看不到文件夹里已有的内容，同名文件也不会被覆盖。",
    expires: "截止时间",
    limitsLabel: "限额",
    limits: "单个文件不超过 {maxFile}；还可上传 {files} 个文件，共 {bytes}",
    choose: "选择文件，或拖到这里",
    chooseHint: "选好就会自动开始上传",
    queued: "等待中",
    uploading: "{p}%",
    done: "已上传",
    retry: "重试",
    allDone: "已上传 {n} 个文件，谢谢！",
    someFailed: "{ok} 个成功，{failed} 个失败",
    noJs: "上传需要启用 JavaScript。",
    footer: "由 Davflare 安全接收",
    notFoundTitle: "链接不存在",
    notFoundBody: "这个文件收集链接不存在或已被删除。",
    expiredTitle: "链接已过期",
    expiredBody:
      "这个文件收集链接已过期，不能再上传。请联系创建者要一个新链接。",
    disabledTitle: "链接已停用",
    disabledBody: "创建者已停用这个文件收集链接。",
    fullTitle: "已收满",
    fullBody: "这个链接的文件数量或总容量已达上限，不能再上传。",
    errors: {
      not_found: "链接不存在",
      expired: "链接已过期",
      disabled: "链接已停用",
      empty_file: "不能上传空文件",
      file_too_large: "文件超过 {max}",
      too_many_files: "已达文件数量上限",
      quota_exceeded: "超出剩余容量",
      too_many_pending: "同时上传的文件过多，请稍后再试",
      folder_gone: "目标文件夹已不存在",
      busy: "服务器繁忙，请重试",
      rate_limited: "操作太频繁，请稍后再试",
      network: "网络错误",
      generic: "上传失败",
    },
  },
  en: {
    badge: "File request",
    title: "Upload files",
    intro:
      "Files you upload go only to the person who created this link. You can't see what's already in the folder, and nothing gets overwritten.",
    expires: "Open until",
    limitsLabel: "Limits",
    limits:
      "Up to {maxFile} per file; {files} more file(s), {bytes} left in total",
    choose: "Choose files, or drop them here",
    chooseHint: "Uploads start right away",
    queued: "Waiting",
    uploading: "{p}%",
    done: "Uploaded",
    retry: "Retry",
    allDone: "Uploaded {n} file(s). Thank you!",
    someFailed: "{ok} uploaded, {failed} failed",
    noJs: "Uploading needs JavaScript enabled.",
    footer: "Received securely by Davflare",
    notFoundTitle: "Link not found",
    notFoundBody: "This file request link doesn't exist or was deleted.",
    expiredTitle: "Link expired",
    expiredBody:
      "This file request link has expired. Ask the person who sent it for a new one.",
    disabledTitle: "Link disabled",
    disabledBody:
      "The person who created this file request link has turned it off.",
    fullTitle: "This link is full",
    fullBody: "This link has reached its file count or total size limit.",
    errors: {
      not_found: "Link not found",
      expired: "Link expired",
      disabled: "Link disabled",
      empty_file: "Empty files can't be uploaded",
      file_too_large: "File is larger than {max}",
      too_many_files: "File count limit reached",
      quota_exceeded: "Not enough space left on this link",
      too_many_pending: "Too many uploads in progress. Try again shortly",
      folder_gone: "The destination folder no longer exists",
      busy: "Server busy. Please retry",
      rate_limited: "Too many requests. Try again shortly",
      network: "Network error",
      generic: "Upload failed",
    },
  },
} as const

function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    vars[name] !== undefined ? String(vars[name]) : match
  )
}

const COLLECT_CSS = `
.note { margin: 16px 0 0; padding: 14px 16px; border-radius: 18px; background: var(--brand-soft); color: var(--fg); white-space: pre-wrap; overflow-wrap: anywhere; font-size: 0.9375rem; }
.drop { margin-top: 22px; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 30px 18px; text-align: center; cursor: pointer;
  border-radius: 24px; border: 1.5px dashed color-mix(in oklch, var(--brand) 45%, var(--hairline)); background: color-mix(in oklch, var(--brand-soft) 50%, transparent);
  transition: background-color .15s ease, border-color .15s ease, transform .15s ease; }
.drop .i { width: 34px; height: 34px; color: var(--brand-strong); margin-bottom: 4px; }
.drop strong { font-size: 1rem; }
.drop span { font-size: 0.8125rem; color: var(--muted); }
.drop:hover, .drop.drag { background: var(--brand-soft); border-color: var(--brand); }
.drop.drag { transform: scale(1.01); }
.drop:focus-within { outline: 3px solid var(--ring); outline-offset: 2px; }
.queue { list-style: none; margin: 16px 0 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.queue li { padding: 12px 14px; border-radius: 16px; background: var(--sunken); }
.queue .row { display: flex; align-items: center; gap: 12px; font-size: 0.875rem; }
.queue .name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.queue .size { color: var(--muted); font-variant-numeric: tabular-nums; }
.queue .state { flex: 0 0 auto; color: var(--muted); font-variant-numeric: tabular-nums; font-weight: 600; }
.queue .bar { margin-top: 9px; height: 5px; border-radius: 999px; background: var(--hairline); overflow: hidden; }
.queue .bar span { display: block; height: 100%; width: calc(var(--p, 0) * 100%); border-radius: inherit; background: var(--brand); transition: width .2s ease; }
.queue li.ok .state { color: var(--success); }
.queue li.ok .bar span { background: var(--success); }
.queue li.err .state { color: var(--danger); }
.queue li.err .bar span { background: var(--danger); }
.queue .retry { appearance: none; border: 0; background: transparent; color: var(--fg); font: inherit; font-weight: 600; font-size: 0.8125rem; cursor: pointer; padding: 4px 10px; border-radius: 999px; }
.queue .retry:hover { background: var(--secondary); }
.summary { margin-top: 16px; text-align: center; font-weight: 600; min-height: 1.5em; }
.summary.err { color: var(--danger); }
`

const UPLOAD_SCRIPT = `(() => {
const data = JSON.parse(document.getElementById("collect-data").textContent);
const T = data.t, base = data.base, PART = data.partSize, FILES_AT_ONCE = 3;
let remainingFiles = data.remainingFiles, remainingBytes = data.remainingBytes;
const $ = (id) => document.getElementById(id);
const input = $("files"), drop = $("drop"), list = $("list"), summary = $("summary"), limitsEl = $("limits");
$("nojs").remove();
$("uploader").hidden = false;
const exp = $("expires");
if (exp) { try { exp.textContent = new Date(exp.dateTime).toLocaleString(); } catch (e) {} }
const fill = (s, v) => s.replace(/\\{(\\w+)\\}/g, (m, k) => (v && v[k] !== undefined ? String(v[k]) : m));
const size = (n) => { const u = ["B", "KB", "MB", "GB"]; let i = 0, v = Math.max(0, n); while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; } return (i === 0 ? Math.round(v) : v.toFixed(1)) + " " + u[i]; };
const errorText = (code) => T.errors[code] || T.errors.generic;
const fail = (code) => { const e = new Error(code); e.code = code; return e; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const retryable = (e) => e && (e.code === "network" || e.code === "busy" || e.code === "rate_limited");
async function retry(fn, tries) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) { if (i + 1 >= tries || !retryable(e)) throw e; await sleep(1000 * (i + 1)); }
  }
}
function codeFor(status, body) { return (body && body.error) || (status === 503 ? "busy" : status === 429 ? "rate_limited" : "generic"); }
async function post(path, body) {
  let res;
  try { res = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
  catch (e) { throw fail("network"); }
  let json = {};
  try { json = await res.json(); } catch (e) {}
  if (!res.ok) throw fail(codeFor(res.status, json));
  return json;
}
function putPart(path, blob, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("PUT", base + path);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded); };
    x.onload = () => { let json = {}; try { json = JSON.parse(x.responseText); } catch (e) {} if (x.status >= 200 && x.status < 300) resolve(json); else reject(fail(codeFor(x.status, json))); };
    x.onerror = () => reject(fail("network"));
    x.send(blob);
  });
}
const updateLimits = () => { if (limitsEl) limitsEl.textContent = fill(T.limitsTpl, { files: remainingFiles, bytes: size(remainingBytes) }); };
const items = [];
let running = 0;
function render(item) {
  item.li.className = item.status === "done" ? "ok" : item.status === "failed" ? "err" : "";
  item.state.textContent = item.status === "queued" ? T.queued : item.status === "done" ? T.done : item.status === "failed" ? errorText(item.code) : fill(T.uploading, { p: Math.floor(item.progress * 100) });
  item.bar.style.setProperty("--p", String(item.status === "done" ? 1 : item.progress));
  item.retryButton.hidden = item.status !== "failed";
}
function add(files) {
  for (const file of files) {
    const li = document.createElement("li");
    const row = document.createElement("div"); row.className = "row";
    const name = document.createElement("span"); name.className = "name"; name.textContent = file.name;
    const sz = document.createElement("span"); sz.className = "size"; sz.textContent = size(file.size);
    const state = document.createElement("span"); state.className = "state";
    const retryButton = document.createElement("button"); retryButton.type = "button"; retryButton.className = "retry"; retryButton.textContent = T.retry;
    const bar = document.createElement("div"); bar.className = "bar"; bar.appendChild(document.createElement("span"));
    row.append(name, sz, state, retryButton); li.append(row, bar); list.appendChild(li);
    const item = { file, li, state, bar, retryButton, status: "queued", progress: 0, code: "" };
    retryButton.addEventListener("click", () => { item.status = "queued"; item.progress = 0; render(item); pump(); });
    items.push(item); render(item);
  }
  summary.textContent = ""; summary.className = "summary";
  pump();
}
async function upload(item) {
  const f = item.file;
  if (f.size === 0) throw fail("empty_file");
  if (f.size > data.maxFileBytes) throw fail("file_too_large");
  const created = await retry(() => post("/create", { name: f.name, size: f.size, type: f.type }), 3);
  try {
    const parts = [];
    for (let n = 1; n <= created.partCount; n++) {
      const start = (n - 1) * PART, blob = f.slice(start, Math.min(f.size, n * PART));
      const part = await retry(() => putPart("/part?uploadId=" + encodeURIComponent(created.uploadId) + "&partNumber=" + n, blob, (loaded) => { item.progress = Math.min(0.99, (start + loaded) / f.size); render(item); }), 3);
      parts.push({ partNumber: part.partNumber, etag: part.etag });
    }
    const done = await retry(() => post("/complete", { uploadId: created.uploadId, parts }), 3);
    remainingFiles = done.remainingFiles; remainingBytes = done.remainingBytes; updateLimits();
  } catch (e) {
    post("/abort", { uploadId: created.uploadId }).catch(() => {});
    throw e;
  }
}
function pump() {
  while (running < FILES_AT_ONCE) {
    const item = items.find((i) => i.status === "queued");
    if (!item) break;
    running++; item.status = "uploading"; item.progress = 0; render(item);
    upload(item).then(() => { item.status = "done"; }, (e) => { item.status = "failed"; item.code = (e && e.code) || "generic"; })
      .then(() => { running--; render(item); pump(); finish(); });
  }
}
function finish() {
  if (running > 0 || items.some((i) => i.status === "queued")) return;
  const ok = items.filter((i) => i.status === "done").length, failed = items.filter((i) => i.status === "failed").length;
  summary.textContent = failed ? fill(T.someFailed, { ok, failed }) : fill(T.allDone, { n: ok });
  summary.className = failed ? "summary err" : "summary";
}
input.addEventListener("change", () => { add(input.files); input.value = ""; });
let depth = 0;
document.addEventListener("dragenter", (e) => { e.preventDefault(); depth++; drop.classList.add("drag"); });
document.addEventListener("dragover", (e) => { e.preventDefault(); });
document.addEventListener("dragleave", () => { depth = Math.max(0, depth - 1); if (!depth) drop.classList.remove("drag"); });
document.addEventListener("drop", (e) => { e.preventDefault(); depth = 0; drop.classList.remove("drag"); if (e.dataTransfer && e.dataTransfer.files.length) add(e.dataTransfer.files); });
})();`

export type CollectMessageKind = "notFound" | "expired" | "disabled" | "full"

export function renderCollectMessage(
  kind: CollectMessageKind,
  lang: PageLang,
  head = false
): Response {
  const t = TEXT[lang]
  const nonce = newNonce()
  const [title, body] =
    kind === "notFound"
      ? [t.notFoundTitle, t.notFoundBody]
      : kind === "expired"
        ? [t.expiredTitle, t.expiredBody]
        : kind === "disabled"
          ? [t.disabledTitle, t.disabledBody]
          : [t.fullTitle, t.fullBody]
  const html = renderPage({
    lang,
    title,
    nonce,
    body: `<article class="card center"><div class="tile brand-tile">${icon(kind === "full" ? "check" : kind === "expired" ? "clock" : "alert")}</div><h1>${escapeHtml(
      title
    )}</h1><p class="lead">${escapeHtml(body)}</p></article>`,
    footer: `${icon("shield")}<span>${escapeHtml(t.footer)}</span>`,
  })
  const status = kind === "notFound" ? 404 : kind === "full" ? 200 : 410
  return htmlResponse(head ? "" : html, status, pageHeaders(nonce))
}

export function renderCollectPage(
  record: CollectRecord,
  token: string,
  lang: PageLang,
  options: { head?: boolean; now?: number } = {}
): Response {
  const now = options.now ?? Date.now()
  const remaining = collectRemaining(record, now)
  if (remaining.files <= 0 || remaining.bytes <= 0)
    return renderCollectMessage("full", lang, options.head)

  const t = TEXT[lang]
  const nonce = newNonce()
  const maxFile = formatPageSize(record.limits.maxFileBytes)
  const errors: Record<string, string> = {}
  for (const [code, text] of Object.entries(t.errors))
    errors[code] = fill(text, { max: maxFile })
  const payload = {
    base: `/collect/${token}`,
    partSize: COLLECT_PART_SIZE,
    maxFileBytes: record.limits.maxFileBytes,
    remainingFiles: remaining.files,
    remainingBytes: remaining.bytes,
    t: {
      queued: t.queued,
      uploading: t.uploading,
      done: t.done,
      retry: t.retry,
      allDone: t.allDone,
      someFailed: t.someFailed,
      // files/bytes are filled in again as uploads complete; maxFile is fixed.
      limitsTpl: fill(t.limits, {
        maxFile,
        files: "{files}",
        bytes: "{bytes}",
      }),
      errors,
    },
  }
  const limits = fill(t.limits, {
    maxFile,
    files: remaining.files,
    bytes: formatPageSize(remaining.bytes),
  })
  const note = record.note
    ? `<p class="note">${escapeHtml(record.note)}</p>`
    : ""
  const body = `<article class="card">
<div class="hero"><div class="tile brand-tile">${icon("upload")}</div><div class="title"><h1>${escapeHtml(t.title)}</h1><p class="sub">${escapeHtml(t.badge)}</p></div></div>
<p class="lead">${escapeHtml(t.intro)}</p>
${note}
<dl class="meta"><dt>${escapeHtml(t.expires)}</dt><dd><time id="expires" datetime="${escapeHtml(new Date(record.expiresAt).toISOString())}">${escapeHtml(
    formatPageDate(record.expiresAt)
  )}</time></dd><dt>${escapeHtml(t.limitsLabel)}</dt><dd id="limits">${escapeHtml(limits)}</dd></dl>
<p id="nojs" class="error">${icon("alert")}<span>${escapeHtml(t.noJs)}</span></p>
<section id="uploader" hidden>
<label id="drop" class="drop"><input id="files" class="sr-only" type="file" multiple>${icon("upload")}<strong>${escapeHtml(t.choose)}</strong><span>${escapeHtml(
    t.chooseHint
  )}</span></label>
<ul id="list" class="queue"></ul>
<p id="summary" class="summary" role="status" aria-live="polite"></p>
</section>
<script id="collect-data" type="application/json">${safeJsonForScript(payload)}</script>
</article>`
  const html = renderPage({
    lang,
    title: t.title,
    body,
    nonce,
    css: COLLECT_CSS,
    script: UPLOAD_SCRIPT,
    footer: `${icon("shield")}<span>${escapeHtml(t.footer)}</span>`,
  })
  return htmlResponse(
    options.head ? "" : html,
    200,
    pageHeaders(nonce, { directives: ["connect-src 'self'"] })
  )
}
