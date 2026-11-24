import { defineMessages } from "@/lib/i18n/core"

export const imagesMessages = defineMessages({
  title: { zh: "图床", en: "Image host" },
  description: {
    zh: "拖入图片即可得到公开直链和 Markdown，适合写博客和发帖。",
    en: "Drop an image, get a public link and Markdown — made for posts and docs.",
  },
  upload: { zh: "上传图片", en: "Upload images" },
  dropTitle: {
    zh: "把图片拖到这里，或点击选择",
    en: "Drop images here, or click to choose",
  },
  dropRelease: { zh: "松开即可上传", en: "Release to upload" },
  dropHint: {
    zh: "支持 JPG、PNG、GIF、WebP、SVG、AVIF，单张不超过 {max}；也可以直接粘贴截图。",
    en: "JPG, PNG, GIF, WebP, SVG, AVIF up to {max} each. You can also paste a screenshot.",
  },
  rejected: {
    zh: ({ count }) => `${count} 个文件不是图片或超过大小上限，已跳过。`,
    en: ({ count }) =>
      `${count} ${Number(count) === 1 ? "file was" : "files were"} skipped (not an image, or too large).`,
  },
  uploading: { zh: "正在上传", en: "Uploading" },
  retry: { zh: "重试", en: "Retry" },
  dismiss: { zh: "移除", en: "Dismiss" },
  failed: { zh: "上传失败", en: "Upload failed" },
  setupTitle: {
    zh: "还没有配置公开域名",
    en: "No public domain configured yet",
  },
  setupBody: {
    zh: "图片已经安全存放，但还没有公开直链：请先在部署环境里设置 SITES_HOST（一个指向本站的独立域名）。在此之前你仍然可以上传和预览，复制链接功能暂不可用。",
    en: "Images are stored safely, but have no public link yet. Set SITES_HOST (a separate domain pointing at this site) in your deployment. Until then you can still upload and preview; copying links stays off.",
  },
  setupGuide: { zh: "查看设置指引", en: "Open setup guide" },
  copyUrl: { zh: "复制链接", en: "Copy URL" },
  copyMarkdown: { zh: "复制 Markdown", en: "Copy Markdown" },
  copyHtml: { zh: "复制 HTML", en: "Copy HTML" },
  copiedUrl: { zh: "链接已复制", en: "URL copied" },
  copiedMarkdown: { zh: "Markdown 已复制", en: "Markdown copied" },
  copiedHtml: { zh: "HTML 已复制", en: "HTML copied" },
  noPublicUrl: {
    zh: "配置 SITES_HOST 后才能复制公开链接",
    en: "Set SITES_HOST to copy public links",
  },
  open: { zh: "在新标签页预览", en: "Preview in a new tab" },
  delete: { zh: "删除图片", en: "Delete image" },
  deleteTitle: { zh: "删除这张图片？", en: "Delete this image?" },
  deleteBody: {
    zh: "「{name}」会被永久删除，正在使用这个链接的文章或网页将无法再显示它。",
    en: "“{name}” is deleted for good. Posts and pages that use its link will stop showing it.",
  },
  deleted: { zh: "图片已删除", en: "Image deleted" },
  emptyTitle: { zh: "还没有图片", en: "No images yet" },
  emptyBody: {
    zh: "拖入第一张图片，立刻得到可以贴到任何地方的链接。",
    en: "Drop your first image and get a link you can paste anywhere.",
  },
  disabledTitle: { zh: "图床未开启", en: "The image host is off" },
  disabledBody: {
    zh: "你可以在「设置 → 功能」里重新打开它。",
    en: "Turn it back on under Settings → Features.",
  },
  loadFailed: { zh: "图片加载失败", en: "Couldn't load your images" },
  count: {
    zh: ({ count }) => `${count} 张`,
    en: ({ count }) => `${count} ${Number(count) === 1 ? "image" : "images"}`,
  },
})
