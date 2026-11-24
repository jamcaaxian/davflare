import { defineMessages } from "@/lib/i18n/core"

const plural = (count: number | string, one: string, other: string) =>
  Number(count) === 1 ? one : other

export const sitesMessages = defineMessages({
  /* page */
  title: { zh: "站点", en: "Sites" },
  description: {
    zh: "把文件夹发布成网站、相册、播客、书架或下载页，托管在你的站点域名上。",
    en: "Publish folders as websites, albums, podcasts, bookshelves or download pages on your sites domain.",
  },
  newSite: { zh: "发布站点", en: "Publish a site" },
  deployZip: { zh: "部署 zip", en: "Deploy a zip" },
  searchPlaceholder: {
    zh: "搜索站点、域名或来源",
    en: "Search sites, domains or sources",
  },
  filterLabel: { zh: "按类型筛选", en: "Filter by type" },
  filterAll: { zh: "全部", en: "All" },
  noMatches: { zh: "没有匹配的站点", en: "No matching sites" },
  loadFailed: { zh: "站点加载失败", en: "Couldn't load your sites" },
  emptyTitle: { zh: "还没有发布任何站点", en: "Nothing published yet" },
  emptyBody: {
    zh: "选一个文件夹，几秒钟就能变成一个公开网站、相册、播客或下载页。也可以直接部署构建好的 zip。",
    en: "Pick a folder and turn it into a public website, album, podcast or download page in seconds. Or deploy a built site from a zip.",
  },
  disabledTitle: { zh: "站点功能已关闭", en: "Sites are switched off" },
  disabledBody: {
    zh: "发布和托管站点的开关目前是关闭的。在「设置 › 功能」里打开后就可以使用，已发布的内容不会丢失。",
    en: "Publishing and hosting sites is turned off. Switch it on in Settings › Features. Anything already published is kept.",
  },
  openFeatures: { zh: "打开「设置 › 功能」", en: "Open Settings › Features" },
  noHostTitle: {
    zh: "还没有配置站点域名",
    en: "No sites domain is configured",
  },
  noHostBody: {
    zh: "站点需要一个独立的域名来托管（和你打开网盘的域名不同）。配置之前，站点可以发布，但还没有公开地址。",
    en: "Sites are served from their own domain, separate from the one you open the drive on. Until it's set, you can publish but sites have no public address.",
  },
  noHostStep1: {
    zh: "给这个 Cloudflare 项目绑定一个自定义域名，例如 sites.你的域名。",
    en: "Bind a custom domain to this Cloudflare project, for example sites.your-domain.",
  },
  noHostStep2: {
    zh: "在项目的环境变量里添加 SITES_HOST，值是这个域名本身（不带 https://），然后重新部署。",
    en: "Add the environment variable SITES_HOST with that hostname (no https://) in the project settings, then redeploy.",
  },
  noHostStep3: {
    zh: "回到这里，站点的地址就会是 https://sites.你的域名/站点名/。",
    en: "Come back here: sites are then served at https://sites.your-domain/<slug>/.",
  },
  noHostWarning: {
    zh: "SITES_HOST 不能和网盘自己的域名相同，否则站点内容会盖住整个网盘。",
    en: "SITES_HOST must not be the drive's own hostname, or site content would shadow the whole app.",
  },

  /* card */
  noAddress: {
    zh: "未配置站点域名，暂无公开地址",
    en: "No public address until the sites domain is set",
  },
  copyLink: { zh: "复制链接", en: "Copy link" },
  linkCopied: { zh: "站点链接已复制", en: "Site link copied" },
  open: { zh: "打开站点", en: "Open site" },
  settings: { zh: "站点设置", en: "Site settings" },
  manageFiles: { zh: "管理文件", en: "Manage files" },
  delete: { zh: "删除", en: "Delete" },
  customDomain: { zh: "自定义域名", en: "Custom domain" },
  protected: { zh: "密码保护", en: "Password" },
  spa: { zh: "单页应用", en: "SPA" },
  statsLine: {
    zh: ({ count, size }) => `${count} 个文件 · ${size}`,
    en: ({ count, size }) =>
      `${count} ${plural(count, "file", "files")} · ${size}`,
  },
  updatedOn: { zh: "更新于 {date}", en: "Updated {date}" },

  /* kinds */
  kindLabel: { zh: "站点类型", en: "Site type" },
  kindStatic: { zh: "静态站点", en: "Website" },
  kindAlbum: { zh: "相册", en: "Album" },
  kindDir: { zh: "公开目录", en: "Directory" },
  kindDocs: { zh: "文档站", en: "Docs" },
  kindPodcast: { zh: "播客", en: "Podcast" },
  kindDownloads: { zh: "下载页", en: "Downloads" },
  kindBookshelf: { zh: "书架", en: "Bookshelf" },
  kindNav: { zh: "导航页", en: "Link page" },
  kindUnknown: { zh: "未知类型", en: "unknown type" },
  blurbStatic: {
    zh: "把一个文件夹原样托管成网站，入口是其中的 index.html。",
    en: "Host a folder as it is. Its index.html is the front page.",
  },
  blurbAlbum: {
    zh: "把照片做成一个可以浏览和放大的相册，只公开网页尺寸的版本。",
    en: "Turn photos into a browsable album with a lightbox, serving web-sized versions.",
  },
  blurbDir: {
    zh: "列出文件夹里的文件并提供下载，不包含子文件夹。",
    en: "List a folder's files for download. Subfolders stay private.",
  },
  blurbDocs: {
    zh: "把 Markdown 笔记渲染成带目录的文档站，附带笔记里用到的图片。",
    en: "Render Markdown notes as a docs site with a table of contents and the images they use.",
  },
  blurbPodcast: {
    zh: "把音频或视频做成播客：播放页加 RSS 订阅地址。",
    en: "Turn audio or video into a podcast: a player page plus an RSS feed.",
  },
  blurbDownloads: {
    zh: "为安装包生成下载页，列出文件名、大小和 SHA-256，可附更新说明。",
    en: "A download page for installers with file name, size and SHA-256, plus optional release notes.",
  },
  blurbBookshelf: {
    zh: "把 PDF 和 EPUB 摆上书架，已有缩略图会作为封面。",
    en: "Put PDFs and EPUBs on a shelf. Existing thumbnails become covers.",
  },
  blurbNav: {
    zh: "用一份链接清单生成一个整洁的导航页，不需要任何文件。",
    en: "Make a tidy link page from a list of links. No files needed.",
  },
  publishAction: { zh: "发布…", en: "Publish…" },
  publishAsSite: { zh: "发布为站点", en: "Publish as a website" },
  publishAsAlbum: { zh: "发布为相册", en: "Publish as an album" },
  publishAsDir: { zh: "发布为公开目录", en: "Publish as a directory" },
  publishAsDocs: { zh: "发布为文档站", en: "Publish as a docs site" },
  publishAsPodcast: { zh: "发布为播客", en: "Publish as a podcast" },
  publishAsDownloads: { zh: "发布为下载页", en: "Publish as a download page" },
  publishAsBookshelf: { zh: "发布为书架", en: "Publish as a bookshelf" },
  publishAsNav: { zh: "发布为导航页", en: "Publish as a link page" },
  cmdNewSite: { zh: "发布新站点", en: "Publish a new site" },
  cmdDeployZip: { zh: "部署站点 zip", en: "Deploy a site from a zip" },

  /* address */
  slugLabel: { zh: "站点地址", en: "Address" },
  slugPlaceholder: { zh: "my-site", en: "my-site" },
  slugHint: {
    zh: "小写字母、数字和连字符，最长 63 个字符。",
    en: "Lowercase letters, numbers and hyphens, up to 63 characters.",
  },
  slugInvalid: {
    zh: "只能用小写字母、数字和连字符，且要以字母或数字开头。",
    en: "Use lowercase letters, numbers and hyphens, starting with a letter or number.",
  },
  slugFree: { zh: "这个地址可以使用。", en: "This address is available." },
  slugUnchecked: {
    zh: "暂时无法检查这个地址是否被占用。",
    en: "Couldn't check whether this address is taken.",
  },
  conflictKind: {
    zh: "「{slug}」已经是一个{kind}，发布会替换它的首页并覆盖同名文件。",
    en: "“{slug}” is already a {kind}. Publishing replaces its front page and same-named files.",
  },
  conflictSource: {
    zh: "「{slug}」之前是从「{source}」发布的，现在换了来源，同名文件会被覆盖。",
    en: "“{slug}” was published from “{source}”. A different source overwrites same-named files.",
  },
  conflictStatic: {
    zh: "「{slug}」已经存在，发布会覆盖同名文件（包括 index.html）。",
    en: "“{slug}” already exists. Publishing overwrites same-named files, index.html included.",
  },

  /* publish dialog */
  pickFolder: { zh: "选择要发布的文件夹", en: "Choose a folder to publish" },
  rootName: { zh: "全部文件", en: "All files" },
  rootNotAllowed: {
    zh: "不能直接发布整个网盘，请选一个子文件夹。",
    en: "The whole drive can't be published. Choose a subfolder.",
  },
  changeFolder: { zh: "换一个文件夹", en: "Choose another folder" },
  selection: { zh: "所选文件", en: "Selected files" },
  reading: { zh: "正在读取…", en: "Reading…" },
  ignored: {
    zh: ({ count }) => `${count} 项不适用，已跳过`,
    en: ({ count }) => `${count} ${plural(count, "item", "items")} skipped`,
  },
  sourceNone: { zh: "没有可发布的文件", en: "Nothing to publish" },
  sourceSite: {
    zh: "整个文件夹将按原样托管",
    en: "The whole folder is hosted as it is",
  },
  sourceFiles: {
    zh: ({ count, size }) => `${count} 个文件 · ${size}`,
    en: ({ count, size }) =>
      `${count} ${plural(count, "file", "files")} · ${size}`,
  },
  sourceDocsRaw: {
    zh: ({ count }) => `${count} 篇笔记`,
    en: ({ count }) => `${count} ${plural(count, "note", "notes")}`,
  },
  sourceDocs: {
    zh: ({ docs, images, size }) =>
      `${docs} 篇笔记 · ${images} 张图片 · 约 ${size}`,
    en: ({ docs, images, size }) =>
      `${docs} ${plural(docs, "note", "notes")} · ${images} ${plural(images, "image", "images")} · about ${size}`,
  },
  subdirsPrivate: {
    zh: ({ count }) => `${count} 个子文件夹不公开`,
    en: ({ count }) =>
      `${count} ${plural(count, "subfolder", "subfolders")} not included`,
  },
  listingFailed: { zh: "读取文件夹失败", en: "Couldn't read the folder" },
  docsReadFailed: { zh: "读取笔记失败", en: "Couldn't read the notes" },
  docsHeading: { zh: "文档", en: "Docs" },
  docsMissing: {
    zh: ({ count }) => `${count} 处图片引用在文件夹里找不到，会保留原文。`,
    en: ({ count }) =>
      `${count} image ${plural(count, "reference was", "references were")} not found and stay as text.`,
  },
  docsOutOfScope: {
    zh: ({ count }) => `${count} 处图片引用指向所选文件夹之外，不会公开。`,
    en: ({ count }) =>
      `${count} image ${plural(count, "reference points", "references point")} outside the folder and won't be published.`,
  },
  docsShortened: {
    zh: ({ count }) => `${count} 篇笔记的文件名过长，页面名会被缩短。`,
    en: ({ count }) =>
      `${count} long note ${plural(count, "name is", "names are")} shortened for the page address.`,
  },
  docsShortenedImages: {
    zh: ({ count }) => `${count} 张图片的文件名过长，会被缩短。`,
    en: ({ count }) =>
      `${count} long image ${plural(count, "name is", "names are")} shortened.`,
  },
  titleLabel: { zh: "站点标题", en: "Title" },
  langLabel: { zh: "页面语言", en: "Page language" },
  langZh: { zh: "中文", en: "中文" },
  langEn: { zh: "English", en: "English" },
  descriptionLabel: { zh: "节目简介", en: "Show description" },
  descriptionPlaceholder: {
    zh: "可选，显示在播放页和订阅源里",
    en: "Optional. Shown on the page and in the feed.",
  },
  originalsLabel: { zh: "同时公开原图", en: "Also publish the originals" },
  originalsHint: {
    zh: "默认只公开网页尺寸的版本，原图（含拍摄位置等信息）保持私有。",
    en: "By default only web-sized versions are published; originals, with their location data, stay private.",
  },
  readmeLabel: {
    zh: "把 {name} 作为更新说明",
    en: "Use {name} as release notes",
  },
  readmeHint: {
    zh: "显示在下载列表上方。",
    en: "Shown above the download list.",
  },
  navLinks: { zh: "链接清单", en: "Links" },
  navPlaceholder: {
    zh: "# 常用\n文档 | https://example.com/docs\n博客 | https://example.com\n\n# 工具\nhttps://example.com/tools",
    en: "# Favourites\nDocs | https://example.com/docs\nBlog | https://example.com\n\n# Tools\nhttps://example.com/tools",
  },
  navFormat: {
    zh: "一行一个链接：「标题 | 网址」。以 # 开头的行是分组名。",
    en: "One link per line as “Title | URL”. Lines starting with # name a group.",
  },
  navCount: {
    zh: ({ count, groups }) => `${count} 个链接，${groups} 个分组`,
    en: ({ count, groups }) =>
      `${count} ${plural(count, "link", "links")} in ${groups} ${plural(groups, "group", "groups")}`,
  },
  navBadLines: {
    zh: "第 {lines} 行不是有效的 http(s) 网址。",
    en: "Line {lines} isn't a valid http(s) address.",
  },
  navTooMany: {
    zh: "链接太多了，最多 1000 个。",
    en: "Too many links. The limit is 1000.",
  },
  emptySite: { zh: "先选一个文件夹。", en: "Choose a folder first." },
  emptyAlbum: {
    zh: "这里没有可发布的照片（支持 JPG、PNG、GIF、WebP、AVIF、HEIC）。",
    en: "There are no photos to publish here (JPG, PNG, GIF, WebP, AVIF and HEIC are supported).",
  },
  emptyDir: { zh: "这个文件夹里没有文件。", en: "This folder has no files." },
  emptyDocs: {
    zh: "这里没有 Markdown 笔记（.md）。",
    en: "There are no Markdown notes (.md) here.",
  },
  emptyPodcast: {
    zh: "这里没有音频或视频文件。",
    en: "There are no audio or video files here.",
  },
  emptyDownloads: {
    zh: "这里没有可下载的文件。",
    en: "There are no files to offer for download here.",
  },
  emptyBookshelf: {
    zh: "这里没有 PDF 或 EPUB 文件。",
    en: "There are no PDF or EPUB files here.",
  },
  emptyNav: { zh: "还没有链接。", en: "There are no links yet." },
  limitCount: {
    zh: ({ count, max }) => `文件太多了：${count} 个，最多 ${max} 个。`,
    en: ({ count, max }) => `Too many files: ${count}, the limit is ${max}.`,
  },
  limitCountDocs: {
    zh: ({ count, docs, images, max }) =>
      `文件太多了：${docs} 篇笔记加 ${images} 张图片共 ${count} 个，最多 ${max} 个。`,
    en: ({ count, docs, images, max }) =>
      `Too many files: ${docs} notes plus ${images} images is ${count}, the limit is ${max}.`,
  },
  limitSize: {
    zh: "内容太大了：{size}，最多 {max}。",
    en: "Too large: {size}, the limit is {max}.",
  },
  publish: { zh: "发布", en: "Publish" },
  publishReplace: { zh: "覆盖并发布", en: "Replace and publish" },
  publishAgain: { zh: "重新发布", en: "Publish again" },
  publishing: { zh: "正在发布…", en: "Publishing…" },
  cancelPublish: { zh: "取消发布", en: "Cancel publishing" },
  progressLabel: { zh: "发布进度", en: "Publishing progress" },
  phasePlanning: { zh: "正在检查并规划…", en: "Checking and planning…" },
  phaseCopying: {
    zh: ({ done, total }) => `正在复制文件 ${done}/${total}`,
    en: ({ done, total }) => `Copying files ${done}/${total}`,
  },
  phaseUploadingDocs: {
    zh: ({ done, total }) => `正在上传页面和图片 ${done}/${total}`,
    en: ({ done, total }) => `Uploading pages and images ${done}/${total}`,
  },
  phaseFinishing: { zh: "正在生成首页…", en: "Writing the front page…" },
  publishFailed: { zh: "发布没有完成", en: "Publishing didn't finish" },
  publishCanceled: { zh: "已取消发布", en: "Publishing canceled" },
  interruptedHint: {
    zh: "站点可能只更新了一部分。再发布一次就能修复，重复发布是安全的。",
    en: "The site may be partly updated. Publish again to fix it; repeating a publish is safe.",
  },
  publishedTitle: { zh: "已发布", en: "Published" },
  publishedNoHost: {
    zh: "「{slug}」已经发布，但还没有配置站点域名，所以暂时没有公开地址。配置 SITES_HOST 后就能访问。",
    en: "“{slug}” is published, but the sites domain isn't set yet, so it has no public address. Set SITES_HOST to open it.",
  },
  summaryFiles: {
    zh: ({ count }) => `已发布 ${count} 个文件`,
    en: ({ count }) => `${count} ${plural(count, "file", "files")} published`,
  },
  summaryLinks: {
    zh: ({ count }) => `已发布 ${count} 个链接`,
    en: ({ count }) => `${count} ${plural(count, "link", "links")} published`,
  },
  summarySkipped: {
    zh: ({ count }) => `（${count} 个无法发布，已跳过）`,
    en: ({ count }) => `(${count} couldn't be published and were skipped)`,
  },
  copyFeed: { zh: "复制订阅地址", en: "Copy feed" },
  feedCopied: { zh: "订阅地址已复制", en: "Feed address copied" },

  /* settings dialog */
  settingsTitle: { zh: "{slug} 的设置", en: "Settings for {slug}" },
  settingsDescription: {
    zh: "单页应用、访问密码和自定义域名。",
    en: "Single-page mode, access password and custom domain.",
  },
  settingsSaved: { zh: "设置已保存", en: "Settings saved" },
  spaTitle: { zh: "单页应用模式", en: "Single-page app" },
  spaHint: {
    zh: "找不到的地址会返回首页 index.html，适合 React、Vue 等前端路由；关闭时会返回 404。",
    en: "Unknown addresses serve index.html, as client-side routers (React, Vue…) expect. Off, they return 404.",
  },
  passwordTitle: { zh: "访问密码", en: "Access password" },
  passwordOn: {
    zh: "已启用：访问者需要输入密码。",
    en: "On: visitors are asked for the password.",
  },
  passwordOff: {
    zh: "未启用：任何人都可以访问。",
    en: "Off: anyone with the link can open it.",
  },
  passwordLabel: { zh: "访问密码", en: "Password" },
  passwordSet: { zh: "设置访问密码", en: "Set a password" },
  passwordReplace: {
    zh: "输入新密码以替换（留空保持不变）",
    en: "Type a new password to replace it (blank keeps it)",
  },
  passwordWillClear: {
    zh: "保存后将取消密码保护",
    en: "Protection is removed on save",
  },
  passwordRemove: { zh: "取消密码", en: "Remove" },
  passwordKeep: { zh: "保留密码", en: "Keep" },
  passwordHint: {
    zh: "浏览器会弹出登录框，用户名可以随便填。",
    en: "Visitors get the browser's sign-in prompt; any username works.",
  },
  domainTitle: { zh: "自定义域名", en: "Custom domain" },
  domainHint: {
    zh: "让站点直接用你自己的域名访问，例如 https://blog.example.com/。",
    en: "Serve the site from your own domain, such as https://blog.example.com/.",
  },
  domainLabel: { zh: "自定义域名", en: "Custom domain" },
  domainPlaceholder: { zh: "blog.example.com", en: "blog.example.com" },
  domainClear: { zh: "清除域名", en: "Clear domain" },
  domainInvalid: {
    zh: "请输入有效的域名，至少包含一个点，例如 blog.example.com。",
    en: "Enter a valid hostname with at least one dot, such as blog.example.com.",
  },
  domainSameAsHost: {
    zh: "不能使用站点域名本身。",
    en: "That's the sites domain itself.",
  },
  domainStep1: {
    zh: "在你的 DNS 里为这个域名添加一条 CNAME 记录，指向 {host}。",
    en: "In your DNS, add a CNAME record for this domain pointing to {host}.",
  },
  domainStep2: {
    zh: "在 Cloudflare 里把同一个域名添加为这个项目的自定义域名。",
    en: "In Cloudflare, add the same domain as a custom domain of this project.",
  },
  domainStep3: {
    zh: "等域名状态变为「活动」后，就可以访问 https://你的域名/ 了。",
    en: "When the domain shows Active, open https://your-domain/.",
  },
  thisApp: { zh: "本应用的域名", en: "this app's domain" },
  domainCert: {
    zh: "域名生效后，HTTPS 证书由 Cloudflare 自动签发和续期。一个域名只能对应一个站点，也不要使用你打开网盘的域名。",
    en: "Once active, Cloudflare issues and renews the HTTPS certificate automatically. One domain serves one site; don't use the domain you open the drive on.",
  },

  /* delete */
  deleteTitle: { zh: "删除站点 {slug}？", en: "Delete {slug}?" },
  deleteBody: {
    zh: "站点里的所有文件会被永久删除，不会进入回收站，原来的源文件夹不受影响。",
    en: "Every file of the site is deleted for good, without going through the trash. The folder it came from isn't touched.",
  },
  deletePurge: {
    zh: "同时清除配置和域名",
    en: "Also remove its settings and domain",
  },
  deletePurgeHint: {
    zh: "取消勾选可以保留配置，以后用同一个地址重新发布时继续沿用。",
    en: "Uncheck to keep the settings for a future publish at the same address.",
  },
  deletePurgeHintConfig: {
    zh: "这个站点设置了单页模式、密码或自定义域名；取消勾选可以保留它们。",
    en: "This site has single-page mode, a password or a custom domain. Uncheck to keep them.",
  },
  deleted: {
    zh: ({ slug, count }) => `已删除 ${slug}（${count} 个文件）`,
    en: ({ slug, count }) =>
      `Deleted ${slug} (${count} ${plural(count, "file", "files")})`,
  },

  /* zip deploy */
  zipTitle: { zh: "部署 zip", en: "Deploy a zip" },
  zipTitleFor: { zh: "把 zip 部署到 {slug}", en: "Deploy a zip to {slug}" },
  zipDescription: {
    zh: "上传构建好的站点压缩包，解压后直接托管。",
    en: "Upload a built site as a zip; it's unpacked and hosted as it is.",
  },
  zipPick: { zh: "选择或拖入 zip 文件", en: "Choose or drop a zip file" },
  zipReading: { zh: "正在读取压缩包…", en: "Reading the archive…" },
  zipLimits: {
    zh: ({ files, size }) => `最多 ${files} 个文件、共 ${size}`,
    en: ({ files, size }) => `Up to ${files} files and ${size} in total`,
  },
  zipSummary: {
    zh: ({ count, size }) => `${count} 个文件 · ${size}`,
    en: ({ count, size }) =>
      `${count} ${plural(count, "file", "files")} · ${size}`,
  },
  zipClear: { zh: "换一个文件", en: "Choose another file" },
  zipInvalid: {
    zh: "这个文件无法解压，请确认它是有效的 zip。",
    en: "This file can't be unpacked. Check that it's a valid zip.",
  },
  zipEmpty: {
    zh: "压缩包里没有可部署的文件。",
    en: "The archive has no files to deploy.",
  },
  zipTooLarge: {
    zh: ({ files, size }) => `压缩包太大了：最多 ${files} 个文件、共 ${size}。`,
    en: ({ files, size }) =>
      `The archive is too large: up to ${files} files and ${size} in total.`,
  },
  zipStripped: {
    zh: "已去掉外层文件夹「{root}」，站点从它里面开始。",
    en: "The outer folder “{root}” was removed; the site starts inside it.",
  },
  zipSkipped: {
    zh: ({ count }) => `已忽略 ${count} 个不安全或多余的条目。`,
    en: ({ count }) =>
      `${count} unsafe or junk ${plural(count, "entry was", "entries were")} ignored.`,
  },
  zipNoIndex: {
    zh: "压缩包根目录没有 index.html，站点首页会是 404。",
    en: "There's no index.html at the top of the archive, so the front page will be a 404.",
  },
  zipReplace: {
    zh: "先清空站点原有文件",
    en: "Remove the site's existing files first",
  },
  zipReplaceHint: {
    zh: "单页模式、密码和域名会保留。不勾选时只覆盖同名文件。",
    en: "Single-page mode, password and domain are kept. Unchecked, only same-named files are replaced.",
  },
  zipDeploy: { zh: "开始部署", en: "Deploy" },
  zipProgress: { zh: "部署进度", en: "Deploy progress" },
  zipPreparing: { zh: "正在准备站点…", en: "Preparing the site…" },
  zipUploading: {
    zh: ({ done, total }) => `正在上传 ${done}/${total} 个文件`,
    en: ({ done, total }) => `Uploading ${done}/${total} files`,
  },
  zipDone: {
    zh: ({ count }) => `已部署 ${count} 个文件`,
    en: ({ count }) => `${count} ${plural(count, "file", "files")} deployed`,
  },
  zipFailed: { zh: "部署没有完成", en: "Deploy didn't finish" },
  zipCanceled: { zh: "已取消部署", en: "Deploy canceled" },
})
