/** Copy for generated site pages (visitors see these; the drive UI has its own i18n). */
import type { SiteLang } from "../api/sites"

const LABELS = {
  album: { zh: "相册", en: "Album" },
  albumCount: { zh: "{count} 张照片", en: "{count} photos" },
  albumEmpty: { zh: "相册里还没有照片。", en: "This album has no photos yet." },
  albumPrev: { zh: "上一张", en: "Previous" },
  albumNext: { zh: "下一张", en: "Next" },
  albumClose: { zh: "关闭", en: "Close" },
  albumOriginal: { zh: "下载原图", en: "Download original" },
  dir: { zh: "公开目录", en: "Shared folder" },
  dirCount: { zh: "{count} 个文件 · {size}", en: "{count} files · {size}" },
  dirEmpty: { zh: "这个目录是空的。", en: "This folder is empty." },
  dirSubdirs: {
    zh: "另有 {count} 个子文件夹未公开。",
    en: "{count} subfolders are not included.",
  },
  download: { zh: "下载", en: "Download" },
  open: { zh: "打开", en: "Open" },
  docs: { zh: "文档", en: "Docs" },
  docsCount: { zh: "{count} 篇文档", en: "{count} documents" },
  docsEmpty: { zh: "还没有文档。", en: "No documents yet." },
  docsToc: { zh: "目录", en: "Contents" },
  podcast: { zh: "播客", en: "Podcast" },
  podcastCount: { zh: "{count} 期节目", en: "{count} episodes" },
  podcastEmpty: { zh: "还没有节目。", en: "No episodes yet." },
  podcastFeed: { zh: "RSS 订阅", en: "RSS feed" },
  podcastFeedHint: {
    zh: "把订阅地址粘贴到任意播客 App。",
    en: "Paste the feed URL into any podcast app.",
  },
  podcastDescription: {
    zh: "{title} · 由 Davflare 发布",
    en: "{title} · published with Davflare",
  },
  downloads: { zh: "下载", en: "Downloads" },
  downloadsCount: {
    zh: "{count} 个文件 · {size}",
    en: "{count} files · {size}",
  },
  downloadsEmpty: {
    zh: "还没有可下载的文件。",
    en: "Nothing to download yet.",
  },
  downloadsNotes: { zh: "更新说明", en: "Release notes" },
  sha256: { zh: "SHA-256 校验值", en: "SHA-256 checksum" },
  bookshelf: { zh: "书架", en: "Bookshelf" },
  bookshelfCount: { zh: "{count} 本 · {size}", en: "{count} books · {size}" },
  bookshelfEmpty: { zh: "书架是空的。", en: "The shelf is empty." },
  nav: { zh: "导航", en: "Links" },
  navCount: { zh: "{count} 个链接", en: "{count} links" },
  navEmpty: { zh: "还没有链接。", en: "No links yet." },
  navUnfiled: { zh: "未分组", en: "Unfiled" },
  notFoundTitle: { zh: "页面不存在", en: "Page not found" },
  notFoundBody: {
    zh: "这个地址上没有内容。",
    en: "There is nothing at this address.",
  },
  lockedTitle: { zh: "需要密码", en: "Password required" },
  lockedBody: {
    zh: "这个站点受密码保护。请在浏览器弹出的对话框中输入访问密码（用户名可留空）。",
    en: "This site is password protected. Enter the password in the browser prompt (any username).",
  },
  footer: { zh: "由 Davflare 发布", en: "Published with Davflare" },
} as const satisfies Record<string, Record<SiteLang, string>>

export type SiteLabel = keyof typeof LABELS

export function label(
  lang: SiteLang,
  key: SiteLabel,
  vars?: Record<string, string | number>
): string {
  const text: string = LABELS[key][lang]
  if (!vars) return text
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match
  )
}
