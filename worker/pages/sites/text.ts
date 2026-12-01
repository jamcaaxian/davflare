/**
 * Small text formats for generated sites: README release notes (a safe Markdown subset — no raw
 * HTML, http(s) links only) and the podcast RSS feed.
 */
import type { SiteLang } from "@shared/api/sites"
import { escapeHtml } from "@shared/sites/html"
import { label } from "@shared/sites/labels"
import { siteMimeType } from "@shared/sites/rules"
import type { PodcastEpisode } from "./pages"

export const RELEASE_NOTES_MAX_CHARS = 100_000

/**
 * Headings (#–###), paragraphs, lists, fenced code, `code`, **bold**, *italic*, [link](https://…),
 * horizontal rules. The text is escaped once up front; link targets come from that escaped text and
 * are not escaped again (legacy double-escaped `&` in URLs).
 */
export function renderReleaseNotes(source: string): string {
  const lines = source
    .replace(/\r\n/g, "\n")
    // eslint-disable-next-line no-control-regex -- strip NUL bytes from user text
    .replace(/\u0000/g, "")
    .slice(0, RELEASE_NOTES_MAX_CHARS)
    .split("\n")
  const parts: string[] = []
  let code: string[] | null = null
  let codeLang = ""
  let list: { tag: "ul" | "ol"; items: string[] } | null = null

  const flushList = () => {
    if (list?.items.length)
      parts.push(
        `<${list.tag}>${list.items.map((item) => `<li>${item}</li>`).join("")}</${list.tag}>`
      )
    list = null
  }
  const inline = (text: string): string =>
    escapeHtml(text)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, "$1<em>$2</em>")
      .replace(
        /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
        (_match, text: string, href: string) =>
          `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`
      )
  const pushItem = (tag: "ul" | "ol", html: string) => {
    if (list && list.tag !== tag) flushList()
    list ??= { tag, items: [] }
    list.items.push(html)
  }

  for (const line of lines) {
    if (code) {
      if (/^```/.test(line)) {
        parts.push(
          `<pre><code${codeLang ? ` class="language-${escapeHtml(codeLang)}"` : ""}>${escapeHtml(code.join("\n"))}</code></pre>`
        )
        code = null
        codeLang = ""
      } else {
        code.push(line)
      }
      continue
    }
    const fence = /^```([\w-]*)\s*$/.exec(line)
    if (fence) {
      flushList()
      code = []
      codeLang = fence[1] ?? ""
      continue
    }
    if (/^(\*\s*\*\s*\*|-{3,}|_{3,})\s*$/.test(line)) {
      flushList()
      parts.push("<hr>")
      continue
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line)
    if (heading) {
      flushList()
      const level = heading[1]!.length + 1 // page already has an <h1>
      parts.push(`<h${level}>${inline(heading[2]!.trim())}</h${level}>`)
      continue
    }
    const bullet = /^[-*]\s+(.+)$/.exec(line)
    if (bullet) {
      pushItem("ul", inline(bullet[1]!))
      continue
    }
    const ordered = /^\d+[.)]\s+(.+)$/.exec(line)
    if (ordered) {
      pushItem("ol", inline(ordered[1]!))
      continue
    }
    flushList()
    if (line.trim()) parts.push(`<p>${inline(line.trim())}</p>`)
  }
  flushList()
  if (code) parts.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`)
  return parts.join("\n")
}

function escapeXml(value: string): string {
  return (
    value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;")
      // eslint-disable-next-line no-control-regex -- strip NUL bytes from user text
      .replace(/\u0000/g, "")
  )
}

function rfc822(value: string): string {
  const time = Date.parse(value)
  return new Date(Number.isFinite(time) ? time : 0).toUTCString()
}

/** `https://<SITES_HOST>/<slug>` (no trailing slash), or null without a sites host. */
export function sitePublicBase(
  sitesHost: string | null,
  slug: string
): string | null {
  const host = (sitesHost ?? "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
  return host && slug ? `https://${host}/${slug}` : null
}

export const PODCAST_FEED_NAME = "feed.xml"

export function renderPodcastFeed(options: {
  lang: SiteLang
  title: string
  description?: string
  base: string | null
  episodes: PodcastEpisode[]
}): string {
  const { lang, base } = options
  const description =
    options.description?.trim() ||
    label(lang, "podcastDescription", { title: options.title })
  const lastBuild = options.episodes[0]
    ? rfc822(options.episodes[0].uploaded)
    : new Date().toUTCString()
  const items = options.episodes
    .map((ep) => {
      const title = ep.name.replace(/\.[^.]+$/, "") || ep.name
      return `    <item>
      <title>${escapeXml(title)}</title>
      <link>${escapeXml(ep.url)}</link>
      <guid isPermaLink="true">${escapeXml(ep.url)}</guid>
      <pubDate>${escapeXml(rfc822(ep.uploaded))}</pubDate>
      <enclosure url="${escapeXml(ep.url)}" length="${Math.max(0, Math.floor(ep.size))}" type="${escapeXml(ep.contentType || siteMimeType(ep.name))}"/>
    </item>`
    })
    .join("\n")
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${escapeXml(options.title)}</title>
    <link>${escapeXml(base ? `${base}/` : PODCAST_FEED_NAME)}</link>
    <description>${escapeXml(description)}</description>
    <language>${lang === "zh" ? "zh-cn" : "en-us"}</language>
    <lastBuildDate>${escapeXml(lastBuild)}</lastBuildDate>
${items}
  </channel>
</rss>
`
}
