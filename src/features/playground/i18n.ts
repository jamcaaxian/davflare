import { defineMessages } from "@/lib/i18n/core"

export const playgroundMessages = defineMessages({
  title: { zh: "MCP 调试台", en: "MCP playground" },
  description: {
    zh: "直接在浏览器里调用 /mcp 的工具，确认 AI 助手接入是否正常。",
    en: "Call /mcp tools right in the browser to check your AI assistant setup.",
  },
  clientConfig: { zh: "客户端配置", en: "Client setup" },

  // Connection
  connection: { zh: "连接", en: "Connection" },
  authLabel: { zh: "身份", en: "Sign in as" },
  authSession: { zh: "当前会话", en: "This session" },
  authToken: { zh: "访问令牌", en: "Access token" },
  tokenLabel: { zh: "访问令牌", en: "Access token" },
  tokenPlaceholder: {
    zh: "粘贴 fd_ 开头的令牌",
    en: "Paste a token starting with fd_",
  },
  tokenHint: {
    zh: "只保存在这个页面里，刷新后就忘掉。令牌需要 MCP 权限。",
    en: "Kept on this page only and forgotten on reload. The token needs the MCP scope.",
  },
  tokenRequired: {
    zh: "先粘贴一个访问令牌。",
    en: "Paste an access token first.",
  },
  connect: { zh: "连接", en: "Connect" },
  reconnect: { zh: "重新连接", en: "Reconnect" },
  statusIdle: { zh: "未连接", en: "Not connected" },
  statusConnecting: { zh: "正在连接…", en: "Connecting…" },
  statusReady: { zh: "已连接", en: "Connected" },
  statusError: { zh: "连接失败", en: "Couldn't connect" },
  sessionNote: {
    zh: "用你当前的登录身份调用，拥有全部权限。",
    en: "Calls run as you, with full access.",
  },
  tokenNote: {
    zh: "用粘贴的令牌调用，只读和目录限制都会生效。",
    en: "Calls run with the pasted token, including its read-only and folder limits.",
  },
  serverSummary: {
    zh: ({ name, version, protocol, count }) =>
      `${name} ${version} · 协议 ${protocol} · ${count} 个工具`,
    en: ({ name, version, protocol, count }) =>
      `${name} ${version} · protocol ${protocol} · ${count} ${Number(count) === 1 ? "tool" : "tools"}`,
  },
  endpoint: { zh: "端点", en: "Endpoint" },

  // Tools
  tools: { zh: "工具", en: "Tools" },
  filterTools: { zh: "筛选工具", en: "Filter tools" },
  noToolsMatch: { zh: "没有匹配的工具", en: "No tools match" },
  connectFirst: {
    zh: "连接后这里会列出全部工具。",
    en: "Tools appear here once connected.",
  },
  groupFiles: { zh: "文件", en: "Files" },
  groupTransfer: { zh: "传输", en: "Transfer" },
  groupSharing: { zh: "分享与回收站", en: "Sharing & trash" },
  groupSites: { zh: "站点与图床", en: "Sites & image host" },
  groupAgents: { zh: "智能体配置", en: "Agent files" },
  groupOther: { zh: "其他", en: "Other" },

  // Annotations
  readOnly: { zh: "只读", en: "Read-only" },
  readOnlyHint: {
    zh: "只读取，不会改动网盘。",
    en: "Only reads; never changes the drive.",
  },
  destructive: { zh: "破坏性", en: "Destructive" },
  destructiveHint: {
    zh: "可能覆盖或删除已有内容。",
    en: "May overwrite or delete existing content.",
  },
  writes: { zh: "写入", en: "Writes" },
  writesHint: {
    zh: "会新增内容，但不会删掉已有的。",
    en: "Adds content without removing what exists.",
  },
  idempotent: { zh: "幂等", en: "Idempotent" },
  idempotentHint: {
    zh: "重复调用同样的参数不会产生额外效果。",
    en: "Repeating the same call has no further effect.",
  },
  openWorld: { zh: "公开", en: "Public" },
  openWorldHint: {
    zh: "会生成任何人都能访问的链接或页面。",
    en: "Creates a link or page anyone can open.",
  },

  // Runner
  pickTool: { zh: "选择一个工具", en: "Pick a tool" },
  pickToolHint: {
    zh: "从左侧列表里选一个工具来试。",
    en: "Choose a tool from the list to try it.",
  },
  notConnected: { zh: "还没有连接", en: "Not connected yet" },
  notConnectedHint: {
    zh: "用当前会话或粘贴一个访问令牌连接，就能挑选工具并运行。",
    en: "Connect with this session or a pasted access token to pick and run tools.",
  },
  arguments: { zh: "参数", en: "Arguments" },
  modeForm: { zh: "表单", en: "Form" },
  modeJson: { zh: "JSON", en: "JSON" },
  noArguments: {
    zh: "这个工具不需要参数。",
    en: "This tool takes no arguments.",
  },
  required: { zh: "必填", en: "Required" },
  defaultValue: {
    zh: ({ value }) => `默认 ${value}`,
    en: ({ value }) => `Default ${value}`,
  },
  useDefault: { zh: "默认", en: "Default" },
  onePerLine: { zh: "每行一个", en: "One per line" },
  jsonValue: { zh: "JSON 值", en: "JSON value" },
  invalidJson: { zh: "不是有效的 JSON", en: "Not valid JSON" },
  argumentsMustBeObject: {
    zh: "参数必须是一个 JSON 对象",
    en: "Arguments must be a JSON object",
  },
  readFile: { zh: "读取文件", en: "Read a file" },
  fileTooLarge: {
    zh: ({ size }) => `文件超过 25 MB（${size}），MCP 无法上传。`,
    en: ({ size }) => `The file is over 25 MB (${size}); MCP cannot upload it.`,
  },
  fileLoaded: {
    zh: ({ name, size }) => `已读取 ${name}（${size}），以 base64 发送。`,
    en: ({ name, size }) => `Loaded ${name} (${size}), sent as base64.`,
  },
  run: { zh: "运行", en: "Run" },
  running: { zh: "正在运行…", en: "Running…" },
  copyCurl: { zh: "复制 curl", en: "Copy curl" },
  curlCopied: {
    zh: "已复制 curl 命令。令牌用环境变量 DAVFLARE_API_KEY 代替。",
    en: "curl copied. The token is read from DAVFLARE_API_KEY.",
  },
  writeWarning: {
    zh: "这个工具会改动网盘里的内容。",
    en: "This tool changes what is stored in the drive.",
  },

  // Result
  result: { zh: "结果", en: "Result" },
  resultEmpty: {
    zh: "运行后结果会显示在这里。",
    en: "Run the tool to see its result here.",
  },
  resultOk: { zh: "成功", en: "Success" },
  resultToolError: { zh: "工具返回错误", en: "Tool error" },
  resultRpcError: { zh: "协议错误", en: "Protocol error" },
  resultHttpError: { zh: "请求失败", en: "Request failed" },
  copyResult: { zh: "复制结果", en: "Copy result" },
  showRaw: { zh: "原始响应", en: "Raw response" },
  showPretty: { zh: "格式化", en: "Formatted" },
  duration: { zh: ({ ms }) => `${ms} 毫秒`, en: ({ ms }) => `${ms} ms` },
  httpStatus: {
    zh: ({ status }) => `HTTP ${status}`,
    en: ({ status }) => `HTTP ${status}`,
  },
  networkFailed: { zh: "无法连接到服务器。", en: "Couldn't reach the server." },
  emptyResponse: {
    zh: "服务器没有返回内容。",
    en: "The server returned no content.",
  },

  // Tool titles (the server sends English titles; these are shown instead)
  tool_list: { zh: "列出文件夹", en: "List folder" },
  tool_upload: { zh: "上传文件", en: "Upload file" },
  tool_download: { zh: "下载文件", en: "Download file" },
  tool_zip: { zh: "打包下载", en: "Zip folder" },
  tool_mkdir: { zh: "新建文件夹", en: "Create folder" },
  tool_delete: { zh: "删除", en: "Delete" },
  tool_search: { zh: "搜索文件", en: "Search files" },
  tool_move: { zh: "移动或重命名", en: "Move or rename" },
  tool_copy: { zh: "复制文件", en: "Copy file" },
  tool_stat: { zh: "文件信息", en: "File info" },
  tool_share_create: { zh: "创建分享链接", en: "Create share link" },
  tool_share_list: { zh: "分享链接列表", en: "List share links" },
  tool_share_revoke: { zh: "撤销分享链接", en: "Revoke share link" },
  tool_trash_list: { zh: "回收站列表", en: "List trash" },
  tool_trash_restore: { zh: "从回收站还原", en: "Restore from trash" },
  tool_trash_empty: { zh: "清空回收站", en: "Empty trash" },
  tool_sites_list: { zh: "站点列表", en: "List sites" },
  tool_sites_config: { zh: "站点设置", en: "Configure site" },
  tool_sites_delete: { zh: "删除站点", en: "Delete site" },
  tool_pull: { zh: "拉取智能体配置", en: "Pull agent files" },
  tool_push: { zh: "推送智能体配置", en: "Push agent files" },
  tool_publish_site: { zh: "文件夹发布为站点", en: "Publish folder as site" },
  tool_image_upload: { zh: "上传到图床", en: "Upload to image host" },
  tool_image_list: { zh: "图床图片列表", en: "List hosted images" },
  tool_image_delete: { zh: "删除图床图片", en: "Delete hosted image" },
})
