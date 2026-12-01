import { defineMessages } from "@/lib/i18n/core"

export const settingsMessages = defineMessages({
  title: { zh: "设置", en: "Settings" },
  description: {
    zh: "外观、功能开关、访问令牌与集成。",
    en: "Appearance, features, access tokens and integrations.",
  },

  /* Navigation ------------------------------------------------------------------------------ */
  navGeneral: { zh: "通用", en: "General" },
  navAccess: { zh: "访问", en: "Access" },
  navConnect: { zh: "连接", en: "Connect" },
  navSystem: { zh: "系统", en: "System" },
  sectionAppearance: { zh: "外观", en: "Appearance" },
  sectionFeatures: { zh: "功能", en: "Features" },
  sectionAccess: { zh: "访问令牌", en: "Access tokens" },
  sectionSessions: { zh: "登录与安全", en: "Sign-in & security" },
  sectionWebdav: { zh: "WebDAV", en: "WebDAV" },
  sectionIntegrations: { zh: "集成", en: "Integrations" },
  sectionAbout: { zh: "存储与关于", en: "Storage & about" },
  hintAppearance: { zh: "主题、语言与密度", en: "Theme, language and density" },
  hintFeatures: {
    zh: "WebDAV、MCP、站点与图床开关",
    en: "WebDAV, MCP, sites and image host",
  },
  hintAccess: {
    zh: "API 密钥与设备专用密码",
    en: "API keys and device passwords",
  },
  hintSessions: {
    zh: "通行密钥与已登录设备",
    en: "Passkeys and signed-in devices",
  },
  hintWebdav: { zh: "地址与各客户端设置", en: "Address and client setup" },
  hintIntegrations: {
    zh: "AI 助手、图床、手机与备份",
    en: "AI assistants, image host, phones, backups",
  },
  hintAbout: {
    zh: "用量、版本与部署检查",
    en: "Usage, version and setup check",
  },

  /* Appearance ------------------------------------------------------------------------------- */
  theme: { zh: "主题", en: "Theme" },
  themeHint: {
    zh: "跟随系统时会随 macOS / iOS / Windows 的外观自动切换。",
    en: "System follows your device's light or dark appearance automatically.",
  },
  language: { zh: "语言", en: "Language" },
  languageHint: {
    zh: "界面文字与日期格式。",
    en: "Interface text and date formats.",
  },
  density: { zh: "文件密度", en: "File density" },
  densityHint: {
    zh: "紧凑模式在同一屏放下更多文件。",
    en: "Compact fits more files on screen.",
  },

  /* Features ----------------------------------------------------------------------------------- */
  featuresIntro: {
    zh: "开关只决定功能是否对外开放，关闭不会删除任何数据。",
    en: "Switches only decide what is reachable. Turning one off never deletes data.",
  },
  flagWebdav: { zh: "WebDAV", en: "WebDAV" },
  flagWebdavHint: {
    zh: "让 Finder、Windows、手机文件 App、rclone 挂载网盘。关闭后外部客户端无法连接，网页端不受影响。",
    en: "Lets Finder, Windows, phone file apps and rclone mount the drive. When off, external clients cannot connect; the web app is unaffected.",
  },
  flagApiKey: { zh: "API 访问", en: "API access" },
  flagApiKeyHint: {
    zh: "允许脚本、davflare-cli、PicGo 用访问令牌调用开放接口。关闭后所有令牌立即失效，但不会被删除。",
    en: "Lets scripts, davflare-cli and PicGo call the Open API with access tokens. When off, every token stops working (none are deleted).",
  },
  flagMcp: { zh: "MCP", en: "MCP" },
  flagMcpHint: {
    zh: "让 Cursor、Claude 等 AI 助手通过 /mcp 管理网盘。",
    en: "Lets AI assistants such as Cursor and Claude manage the drive through /mcp.",
  },
  flagSites: { zh: "静态站点", en: "Static sites" },
  flagSitesHint: {
    zh: "把文件夹发布成网站：相册、文档、播客、下载页……",
    en: "Publish folders as websites: albums, docs, podcasts, download pages…",
  },
  flagImageHost: { zh: "图床", en: "Image host" },
  flagImageHostHint: {
    zh: "拖入图片即得公开外链，适合 Markdown 与截图工具。",
    en: "Drop images in for public links, made for Markdown and screenshot tools.",
  },
  needsApiKey: { zh: "需要 API 访问", en: "Needs API access" },
  needsSitesHost: { zh: "需要 SITES_HOST", en: "Needs SITES_HOST" },
  mcpBlocked: {
    zh: "MCP 已开启，但它依赖的 API 访问是关闭的，所以 /mcp 暂时不可用。",
    en: "MCP is on, but the API access it relies on is off, so /mcp is unavailable.",
  },
  sitesHostMissing: {
    zh: "还没有设置 SITES_HOST，站点和图床外链暂时无法对外访问。",
    en: "SITES_HOST is not set yet, so sites and image links are not reachable.",
  },
  disableTitle: { zh: "关闭{name}？", en: "Turn off {name}?" },
  disableWebdav: {
    zh: "已挂载的客户端会立刻断开，同步软件会报错。网盘里的文件不受影响。",
    en: "Mounted clients disconnect immediately and sync apps will report errors. Your files are untouched.",
  },
  disableApiKey: {
    zh: "所有访问令牌会立即失效，包括 WebDAV 设备专用密码；MCP 也会随之不可用。",
    en: "Every access token stops working at once, including WebDAV device passwords; MCP goes down with it.",
  },
  disableMcp: {
    zh: "已连接的 AI 助手会失去访问权限。",
    en: "Connected AI assistants lose access.",
  },
  disableSites: {
    zh: "已发布的站点会返回 404。站点文件仍保留在 sites/ 文件夹里。",
    en: "Published sites will answer 404. Their files stay in the sites/ folder.",
  },
  disableImageHost: {
    zh: "已分享出去的图片外链会失效。图片本身不会被删除。",
    en: "Image links you have shared stop working. The images are not deleted.",
  },
  turnOff: { zh: "关闭", en: "Turn off" },
  flagOn: { zh: "已开启{name}", en: "{name} is on" },
  flagOff: { zh: "已关闭{name}", en: "{name} is off" },
  flagFailed: {
    zh: "没能保存开关，请重试。",
    en: "Couldn't save the switch. Try again.",
  },
  deployFacts: { zh: "部署配置", en: "Deployment" },
  deployFactsHint: {
    zh: "这些值来自 Cloudflare 环境变量，在控制台或 wrangler 里修改。",
    en: "These come from Cloudflare environment variables; change them in the dashboard or with wrangler.",
  },
  publicRead: { zh: "公开读取", en: "Public read" },
  publicReadHint: {
    zh: "WEBDAV_PUBLIC_READ：开启后任何人都能匿名浏览和下载 WebDAV 内容。",
    en: "WEBDAV_PUBLIC_READ: when on, anyone can browse and download over WebDAV anonymously.",
  },
  sitesHost: { zh: "站点域名", en: "Sites hostname" },
  sitesHostHint: {
    zh: "SITES_HOST：发布的站点与图床外链使用这个独立域名。",
    en: "SITES_HOST: the separate hostname that serves sites and image links.",
  },
  on: { zh: "开启", en: "On" },
  off: { zh: "关闭", en: "Off" },
  notSet: { zh: "未设置", en: "Not set" },

  /* Access tokens --------------------------------------------------------------------------- */
  accessIntro: {
    zh: "给每个脚本、AI 助手和 WebDAV 设备单独发一个令牌，丢了只吊销那一个。",
    en: "Give every script, AI assistant and WebDAV device its own token, and revoke just that one if it leaks.",
  },
  newToken: { zh: "新建令牌", en: "New token" },
  apiTokensTitle: { zh: "API 与 MCP", en: "API & MCP" },
  apiTokensHint: {
    zh: "用于开放接口、davflare-cli、PicGo 和 AI 助手。",
    en: "For the Open API, davflare-cli, PicGo and AI assistants.",
  },
  deviceTokensTitle: { zh: "WebDAV 设备", en: "WebDAV devices" },
  deviceTokensHint: {
    zh: "每台设备一个专用密码，可设为只读或只开放某个文件夹。",
    en: "One password per device, optionally read-only or limited to a folder.",
  },
  noApiTokens: { zh: "还没有 API 令牌。", en: "No API tokens yet." },
  noDeviceTokens: {
    zh: "还没有设备专用密码。为手机、电脑各建一个，比共用主密码安全得多。",
    en: "No device passwords yet. One per phone or computer is far safer than sharing the owner password.",
  },
  scopeApi: { zh: "开放接口", en: "Open API" },
  scopeMcp: { zh: "MCP", en: "MCP" },
  scopeWebdav: { zh: "WebDAV", en: "WebDAV" },
  readOnly: { zh: "只读", en: "Read-only" },
  rootBadge: { zh: "仅 /{root}", en: "/{root} only" },
  createdAgo: { zh: "创建于{time}", en: "Created {time}" },
  lastUsedAgo: { zh: "最近使用：{time}", en: "Last used {time}" },
  neverUsed: { zh: "从未使用", en: "Never used" },
  expiresOn: { zh: "{date} 过期", en: "Expires {date}" },
  expired: { zh: "已过期", en: "Expired" },
  revoke: { zh: "吊销", en: "Revoke" },
  revokeTitle: { zh: "吊销「{name}」？", en: "Revoke “{name}”?" },
  revokeDescription: {
    zh: "使用这个令牌的脚本或设备会立即失去访问权限，此操作无法撤销。",
    en: "Scripts or devices using this token lose access immediately. This can't be undone.",
  },
  revoked: { zh: "已吊销「{name}」", en: "Revoked “{name}”" },
  apiKeyOffBanner: {
    zh: "API 访问已关闭，所有令牌暂时都无法使用。",
    en: "API access is off, so no token works right now.",
  },
  openFeatures: { zh: "前往功能开关", en: "Open features" },

  wizardTitle: { zh: "新建访问令牌", en: "New access token" },
  wizardPurposeHint: { zh: "这个令牌给谁用？", en: "Who is this token for?" },
  purposeApi: { zh: "脚本与开放接口", en: "Scripts & Open API" },
  purposeApiHint: {
    zh: "curl、davflare-cli、PicGo、iOS 快捷指令",
    en: "curl, davflare-cli, PicGo, iOS Shortcuts",
  },
  purposeMcp: { zh: "AI 助手", en: "AI assistant" },
  purposeMcpHint: {
    zh: "Cursor、Claude Desktop 通过 /mcp 连接",
    en: "Cursor or Claude Desktop over /mcp",
  },
  purposeDevice: { zh: "WebDAV 设备", en: "WebDAV device" },
  purposeDeviceHint: {
    zh: "Finder、手机文件 App、rclone、Obsidian 的专用密码",
    en: "A dedicated password for Finder, phone apps, rclone or Obsidian",
  },
  tokenName: { zh: "名称", en: "Name" },
  tokenNamePlaceholderApi: {
    zh: "例如：家里 NAS 的备份脚本",
    en: "e.g. NAS backup script",
  },
  tokenNamePlaceholderMcp: { zh: "例如：Cursor", en: "e.g. Cursor" },
  tokenNamePlaceholderDevice: { zh: "例如：我的 iPhone", en: "e.g. My iPhone" },
  permissions: { zh: "权限", en: "Permissions" },
  scopeApiHint: { zh: "调用 /api/* 开放接口", en: "Call the /api/* Open API" },
  scopeMcpHint: { zh: "连接 /mcp", en: "Connect to /mcp" },
  scopeWebdavHint: {
    zh: "作为 WebDAV 密码登录",
    en: "Sign in to WebDAV as the password",
  },
  readOnlyHint: {
    zh: "只能浏览和下载，不能上传、改名或删除。",
    en: "Browse and download only; no uploads, renames or deletes.",
  },
  rootLabel: { zh: "可访问的文件夹", en: "Folder access" },
  rootHint: {
    zh: "令牌只能看到这个文件夹及其子文件夹。",
    en: "The token only sees this folder and what is inside it.",
  },
  wholeDrive: { zh: "整个网盘", en: "Entire drive" },
  chooseFolder: { zh: "选择文件夹…", en: "Choose folder…" },
  expiry: { zh: "有效期", en: "Expires" },
  expiryNever: { zh: "永不", en: "Never" },
  expiry7d: { zh: "7 天", en: "7 days" },
  expiry30d: { zh: "30 天", en: "30 days" },
  expiry90d: { zh: "90 天", en: "90 days" },
  expiry1y: { zh: "1 年", en: "1 year" },
  nameRequired: { zh: "请填写名称。", en: "Give it a name." },
  scopesRequired: {
    zh: "至少选择一项权限。",
    en: "Pick at least one permission.",
  },
  next: { zh: "继续", en: "Continue" },
  createToken: { zh: "创建令牌", en: "Create token" },
  creating: { zh: "正在创建…", en: "Creating…" },
  createFailed: {
    zh: "没能创建令牌：{message}",
    en: "Couldn't create the token: {message}",
  },
  revealTitle: { zh: "令牌已创建", en: "Token created" },
  revealWarning: {
    zh: "这个令牌只显示这一次，关闭前请复制保存。",
    en: "This token is shown only once. Copy it before you close this.",
  },
  token: { zh: "令牌", en: "Token" },
  copyToken: { zh: "复制令牌", en: "Copy token" },
  qrCode: { zh: "二维码", en: "QR code" },
  qrHint: {
    zh: "用手机扫码，把连接信息直接带到设备上。",
    en: "Scan with your phone to carry the details over.",
  },
  connectionDetails: { zh: "连接信息", en: "Connection details" },
  serverUrl: { zh: "服务器地址", en: "Server" },
  username: { zh: "用户名", en: "Username" },
  password: { zh: "密码", en: "Password" },
  passwordIsToken: {
    zh: "密码就是上面的令牌。",
    en: "The password is the token above.",
  },
  done: { zh: "完成", en: "Done" },

  pickerTitle: { zh: "选择文件夹", en: "Choose a folder" },
  pickerRoot: { zh: "全部文件", en: "All files" },
  pickerEmpty: { zh: "这里没有子文件夹。", en: "No folders here." },
  pickerUse: { zh: "使用此文件夹", en: "Use this folder" },
  pickerFailed: { zh: "加载失败", en: "Couldn't load" },

  /* WebDAV ---------------------------------------------------------------------------------------- */
  webdavIntro: {
    zh: "用任何 WebDAV 客户端挂载网盘：Finder、Windows、手机文件 App、rclone、Obsidian……",
    en: "Mount the drive in any WebDAV client: Finder, Windows, phone file apps, rclone, Obsidian…",
  },
  connection: { zh: "连接", en: "Connection" },
  address: { zh: "地址", en: "Address" },
  devicePasswordHint: {
    zh: "推荐为每台设备创建专用密码（可只读、可限定文件夹、可单独吊销）；也可以直接用主密码。",
    en: "Prefer a password per device (read-only or folder-limited, revocable on its own). The owner password works too.",
  },
  createDevicePassword: {
    zh: "创建设备专用密码",
    en: "Create a device password",
  },
  ownerPasswordNote: {
    zh: "主密码（部署时设置）",
    en: "Owner password (set at deploy)",
  },
  webdavOff: {
    zh: "WebDAV 开关已关闭，外部客户端暂时无法连接。",
    en: "WebDAV is switched off, so external clients cannot connect.",
  },
  publicReadOn: {
    zh: "公开读取已开启：任何人都能匿名浏览和下载 WebDAV 内容。",
    en: "Public read is on: anyone can browse and download over WebDAV anonymously.",
  },
  sizeLimit: {
    zh: "单个文件需小于 100 MB（Cloudflare 的请求体上限）。更大的文件请用网页或 davflare-cli 上传。",
    en: "Single files must stay under 100 MB (Cloudflare's request limit). Upload bigger files from the web app or davflare-cli.",
  },
  clientsTitle: { zh: "客户端设置", en: "Client setup" },
  clientsHint: {
    zh: "选择你的客户端，照着填就行。",
    en: "Pick your client and follow along.",
  },

  /* Sign-in & security ------------------------------------------------------------------------ */
  securityIntro: {
    zh: "管理登录方式和已登录的设备。",
    en: "Manage how you sign in and where you are signed in.",
  },
  passkeysTitle: { zh: "通行密钥", en: "Passkeys" },
  passkeysHint: {
    zh: "用面容、指纹或设备密码登录。比密码更快，也不会被钓鱼网站骗走。",
    en: "Sign in with Face ID, a fingerprint or your device PIN. Faster than a password and phishing-proof.",
  },
  addPasskey: { zh: "添加通行密钥", en: "Add a passkey" },
  addingPasskey: {
    zh: "请在弹出的窗口中确认…",
    en: "Confirm in the system prompt…",
  },
  passkeyAdded: { zh: "已添加通行密钥", en: "Passkey added" },
  passkeyFailed: {
    zh: "没能添加通行密钥：{message}",
    en: "Couldn't add the passkey: {message}",
  },
  passkeyExists: {
    zh: "这台设备上已经有这个网盘的通行密钥了。",
    en: "This device already has a passkey for this drive.",
  },
  passkeysEmpty: {
    zh: "还没有通行密钥。添加一个，下次登录只需看一眼或摸一下。",
    en: "No passkeys yet. Add one and next time sign-in is a glance or a touch.",
  },
  passkeysUnsupported: {
    zh: "这个浏览器不支持通行密钥。",
    en: "This browser doesn't support passkeys.",
  },
  passkeySynced: { zh: "已同步", en: "Synced" },
  passkeyThisDevice: { zh: "仅此设备", en: "This device only" },
  addedAgo: { zh: "添加于{time}", en: "Added {time}" },
  passkeyRename: { zh: "重命名", en: "Rename" },
  passkeyRenameTitle: { zh: "重命名通行密钥", en: "Rename passkey" },
  passkeyRenamed: { zh: "已重命名", en: "Renamed" },
  passkeyDeleteTitle: {
    zh: "删除通行密钥「{name}」？",
    en: "Delete the passkey “{name}”?",
  },
  passkeyDeleteDescription: {
    zh: "之后无法再用它登录。设备上保存的凭据需要在系统的密码管理中另行删除。",
    en: "You won't be able to sign in with it. Remove the saved credential from your device's password manager as well.",
  },
  passkeyDeleted: { zh: "已删除通行密钥", en: "Passkey deleted" },
  passkeyDomain: {
    zh: "通行密钥与当前域名 {host} 绑定。",
    en: "Passkeys are tied to this domain, {host}.",
  },
  sessionsTitle: { zh: "已登录的设备", en: "Signed-in devices" },
  sessionsHint: {
    zh: "30 天不活动的会话会自动过期。",
    en: "Sessions expire after 30 days without activity.",
  },
  thisDevice: { zh: "当前设备", en: "This device" },
  activeAgo: { zh: "活跃于{time}", en: "Active {time}" },
  signedInAgo: { zh: "登录于{time}", en: "Signed in {time}" },
  unknownDevice: { zh: "未知设备", en: "Unknown device" },
  signOut: { zh: "退出", en: "Sign out" },
  signOutTitle: { zh: "让「{device}」退出登录？", en: "Sign out “{device}”?" },
  signOutDescription: {
    zh: "这台设备需要重新登录才能访问网盘。",
    en: "That device will need to sign in again.",
  },
  signedOut: { zh: "已让该设备退出登录", en: "Signed that device out" },
  signOutOthers: { zh: "退出其他所有设备", en: "Sign out everywhere else" },
  signOutOthersTitle: {
    zh: "退出其他所有设备？",
    en: "Sign out everywhere else?",
  },
  signOutOthersDescription: {
    zh: "除了现在这台，所有浏览器都需要重新登录。",
    en: "Every browser except this one will need to sign in again.",
  },
  signedOutOthers: {
    zh: "已退出 {count} 台设备",
    en: "Signed out {count} devices",
  },
  noOtherSessions: {
    zh: "没有其他已登录的设备。",
    en: "You're not signed in anywhere else.",
  },
  passwordTitle: { zh: "主密码", en: "Owner password" },
  passwordHint: {
    zh: "主密码就是部署时设置的 WEBDAV_PASSWORD。更换：运行 wrangler secret put WEBDAV_PASSWORD，然后在这里退出其他所有设备。",
    en: "The owner password is the WEBDAV_PASSWORD set at deploy. To change it, run wrangler secret put WEBDAV_PASSWORD, then sign out everywhere else here.",
  },

  /* Integrations ------------------------------------------------------------------------------ */
  integrationsIntro: {
    zh: "把 Davflare 接进你的工具：AI 助手、截图工具、手机、备份脚本和笔记应用。",
    en: "Bring Davflare into your tools: AI assistants, screenshot apps, phones, backup scripts and notes.",
  },
  needsToken: { zh: "需要访问令牌", en: "Needs an access token" },
  needsFlag: { zh: "需要开启{name}", en: "Needs {name}" },
  makeToken: { zh: "创建令牌", en: "Create a token" },
  download: { zh: "下载", en: "Download" },
  showDetails: { zh: "查看配置", en: "Show setup" },
  hideDetails: { zh: "收起", en: "Hide" },
  copiedThing: { zh: "已复制{label}", en: "Copied {label}" },
  placeholderNote: {
    zh: "把配置里的 YOUR_API_KEY 换成你的访问令牌。",
    en: "Replace YOUR_API_KEY with your access token.",
  },
  mcpTitle: { zh: "AI 助手", en: "AI assistants" },
  mcpDescription: {
    zh: "接入 Cursor 或 Claude Desktop。配置里只放环境变量占位符，密钥不会写进文件。",
    en: "Connect Cursor or Claude Desktop. Configs hold only an environment placeholder, never the key.",
  },
  mcpEnvHint: {
    zh: "启动客户端前设置环境变量：export DAVFLARE_API_KEY=<你的令牌>",
    en: "Set the environment variable before launching the client: export DAVFLARE_API_KEY=<your token>",
  },
  mcpTokenNote: {
    zh: "创建一个带 MCP 权限的令牌，再把它设为环境变量 DAVFLARE_API_KEY。",
    en: "Create a token with the MCP permission, then set it as the DAVFLARE_API_KEY environment variable.",
  },
  clientLabel: { zh: "客户端", en: "Client" },
  mcpHintDesktop: {
    zh: "合并进 claude_desktop_config.json。Claude Desktop 只支持本地进程，所以用 mcp-remote 桥接 /mcp。",
    en: "Merge into claude_desktop_config.json. Claude Desktop only runs local processes, so mcp-remote bridges /mcp.",
  },
  mcpHintCode: {
    zh: "在终端运行一次，Claude Code 会记住这个服务器。",
    en: "Run once in a terminal; Claude Code remembers the server.",
  },
  mcpHintCursor: {
    zh: "保存为 ~/.cursor/mcp.json，或项目里的 .cursor/mcp.json，然后重启 Cursor。",
    en: "Save as ~/.cursor/mcp.json or .cursor/mcp.json in a project, then restart Cursor.",
  },
  upicHint: {
    zh: "uPic：偏好设置 → 图床 → ＋ → 自定义，按下面的值填写。",
    en: "uPic: Preferences → Hosts → + → Custom, then fill in the values below.",
  },
  sharexHint: {
    zh: "ShareX：目标 → 自定义上传器设置 → 导入这个 .sxcu 文件。",
    en: "ShareX: Destinations → Custom uploader settings → import this .sxcu file.",
  },
  typoraHint: {
    zh: "Typora：偏好设置 → 图像 → 上传服务选「自定义命令」，粘贴下面的命令。",
    en: "Typora: Preferences → Image → set the upload service to Custom Command and paste this.",
  },
  mobileIosHint: {
    zh: "快捷指令：新建快捷指令，接收分享菜单里的文件，添加「获取 URL 内容」，按下面的值填写。",
    en: "Shortcuts: create a shortcut that accepts files from the share sheet, add “Get Contents of URL” and fill in these values.",
  },
  mobileAndroidHint: {
    zh: "HTTP Shortcuts：新建快捷方式，用「从 cURL 导入」粘贴下面的命令，或照配置手动创建。",
    en: "HTTP Shortcuts: create a shortcut with “Import from cURL” using the command below, or follow the recipe.",
  },
  aboutIntro: {
    zh: "存储用量、版本，以及部署是否健康。",
    en: "Storage use, version, and whether the deployment is healthy.",
  },
  domain: { zh: "域名", en: "Domain" },
  setupWarningsHint: {
    zh: "能正常使用，但有几处值得看一眼。",
    en: "Everything works, but a few things deserve a look.",
  },
  setupMcpHint: {
    zh: "Cursor 的 mcp.json 片段。把 <apiKey> 换成访问令牌。",
    en: "A Cursor mcp.json snippet. Replace <apiKey> with an access token.",
  },
  openPlayground: { zh: "在调试台里试试", en: "Try it in the playground" },
  skillTitle: { zh: "Agent 技能", en: "Agent skill" },
  skillDescription: {
    zh: "官方 SKILL.md：告诉 AI 助手这个网盘能做什么、该怎么用。",
    en: "The official SKILL.md: teaches assistants what this drive can do and how.",
  },
  imageHostTitle: { zh: "图床客户端", en: "Image host clients" },
  imageHostDescription: {
    zh: "ShareX、Typora、PicGo 一键上传截图，直接拿到外链。",
    en: "Upload screenshots from ShareX, Typora or PicGo and get a link right away.",
  },
  sharexFile: { zh: "ShareX 配置（.sxcu）", en: "ShareX uploader (.sxcu)" },
  typoraCommand: { zh: "Typora 自定义命令", en: "Typora custom command" },
  picgoHint: {
    zh: "PicGo / PicList：安装 picgo-plugin-davflare 插件，填入网盘地址和访问令牌。",
    en: "PicGo / PicList: install picgo-plugin-davflare and enter the drive address and an access token.",
  },
  backupTitle: { zh: "定时备份", en: "Scheduled backup" },
  backupDescription: {
    zh: "用 davflare-cli 定时同步本地文件夹，放进 crontab 或 GitHub Actions。",
    en: "Sync a local folder on a schedule with davflare-cli, from crontab or GitHub Actions.",
  },
  mobileTitle: { zh: "手机上传", en: "Upload from your phone" },
  mobileDescription: {
    zh: "iOS 快捷指令或 Android HTTP Shortcuts：在分享菜单里一键上传。",
    en: "iOS Shortcuts or Android HTTP Shortcuts: upload from the share sheet in one tap.",
  },
  mobileFolder: { zh: "目标文件夹", en: "Destination folder" },
  mobileUpload: { zh: "上传到网盘", en: "Upload to drive" },
  mobileImages: { zh: "上传到图床", en: "Upload to image host" },
  copyValues: { zh: "复制配置值", en: "Copy values" },
  copyCurl: { zh: "复制 curl", en: "Copy curl" },
  downloadRecipe: { zh: "下载 Android 配置", en: "Download Android recipe" },
  obsidianTitle: { zh: "Obsidian 同步", en: "Obsidian sync" },
  obsidianDescription: {
    zh: "用 Remotely Save 插件把笔记库同步到网盘。",
    en: "Sync a vault to the drive with the Remotely Save plugin.",
  },
  copyServer: { zh: "复制服务器地址", en: "Copy server" },
  copyUsername: { zh: "复制用户名", en: "Copy username" },
  copyGuide: { zh: "复制完整设置", en: "Copy all settings" },

  /* Storage & about --------------------------------------------------------------------------- */
  storageTitle: { zh: "存储", en: "Storage" },
  storageUsedOf: { zh: "已用 {used}", en: "{used} used" },
  storageFiles: { zh: "{count} 个文件", en: "{count} files" },
  storageInternal: {
    zh: "缩略图、回收站等内部数据 {size}",
    en: "Thumbnails, trash and other internal data: {size}",
  },
  storageFreeTier: {
    zh: "R2 每月含 10 GB 免费存储，超出部分按量计费，没有硬性上限。",
    en: "R2 includes 10 GB free each month; beyond that you pay per use, with no hard cap.",
  },
  recount: { zh: "重新统计", en: "Recount" },
  countedAgo: { zh: "统计于{time}", en: "Counted {time}" },
  aboutTitle: { zh: "关于", en: "About" },
  version: { zh: "版本", en: "Version" },
  runtime: { zh: "运行环境", en: "Runtime" },
  runtimeValue: {
    zh: "Cloudflare Workers · R2",
    en: "Cloudflare Workers · R2",
  },
  setupCheck: { zh: "部署检查", en: "Setup check" },
  setupCheckHint: {
    zh: "逐项确认 R2、WebDAV、HTTPS、站点域名和 MCP 是否就绪。",
    en: "Check R2, WebDAV, HTTPS, the sites hostname and MCP one by one.",
  },
  runCheck: { zh: "运行检查", en: "Run check" },

  /* Setup page --------------------------------------------------------------------------------- */
  setupTitle: { zh: "部署检查", en: "Setup check" },
  setupDescription: {
    zh: "逐项确认 R2、WebDAV、功能开关、站点域名和 MCP 是否就绪。",
    en: "Check R2, WebDAV, feature switches, the sites domain and MCP one by one.",
  },
  setupRunning: { zh: "正在检查…", en: "Checking…" },
  setupReady: { zh: "一切就绪", en: "All set" },
  setupReadyHint: { zh: "所有检查都通过了。", en: "Every check passed." },
  setupIssues: { zh: "{count} 项需要处理", en: "{count} to fix" },
  setupIssuesHint: {
    zh: "按提示修复后重新检查。",
    en: "Fix them using the hints, then check again.",
  },
  setupWarnings: { zh: "{count} 项建议关注", en: "{count} worth a look" },
  setupFailed: {
    zh: "检查没能完成：{message}",
    en: "The check couldn't run: {message}",
  },
  recheck: { zh: "重新检查", en: "Check again" },
  checkedAgo: { zh: "检查于{time}", en: "Checked {time}" },
  statusGreen: { zh: "正常", en: "OK" },
  statusRed: { zh: "需修复", en: "Fix" },
  statusWarn: { zh: "建议", en: "Note" },
  statusSkipped: { zh: "已跳过", en: "Skipped" },
  docs: { zh: "文档", en: "Docs" },
  mcpConfig: { zh: "MCP 客户端配置", en: "MCP client config" },
})
