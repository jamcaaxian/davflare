/**
 * Long-form bilingual copy (client guides, plugin tips). Kept as data next to the UI rather than in
 * the message catalog: it is prose, rendered as lists, and only ever shown in Settings.
 */
import { useCallback } from "react"

import { useLocale } from "@/lib/i18n"

export interface Localized {
  zh: string
  en: string
}

/** Pick the active language and fill `{name}` placeholders. */
export function useLocalized() {
  const locale = useLocale()
  return useCallback(
    (text: Localized, vars: Record<string, string> = {}) =>
      text[locale].replace(
        /\{(\w+)\}/g,
        (match, name: string) => vars[name] ?? match
      ),
    [locale]
  )
}

export type WebdavClientId =
  "finder" | "windows" | "ios" | "android" | "rclone" | "obsidian" | "legado"

export interface WebdavClientGuide {
  id: WebdavClientId
  name: Localized
  steps: Localized[]
  note?: Localized
  /** Shell snippet built from the connection details. */
  code?: (vars: { url: string; username: string }) => string
}

const L = (zh: string, en: string): Localized => ({ zh, en })

export const OBSIDIAN_TIPS: Localized[] = [
  L(
    "新建的库先在「设置 → 第三方插件」里点「退出受限模式」，才会出现「浏览」按钮；搜索并安装 Remotely Save。",
    "In a new vault, first click “Turn on community plugins” in Settings → Community plugins, then browse for and install Remotely Save."
  ),
  L(
    "远程服务选 Webdav，服务器地址填 {url}。",
    "Choose Webdav as the remote service and enter {url} as the server address."
  ),
  L(
    "用户名填 {username}，密码填设备专用密码（或主密码）。",
    "Username {username}; password: a device password (or the owner password)."
  ),
  L("鉴权类型选 basic。", "Auth type: basic."),
  L(
    "Depth 设置保持默认「只支持 depth='1'」（depth='infinity' 也可用，但大库单次请求更重）。",
    "Depth header: keep the default “only supports depth='1'” (infinity works too but is heavier on large vaults)."
  ),
  L(
    "远端基文件夹留空即用库名；多台设备库名不同时，统一改成同一个名字并点「确认」保存。",
    "Leave Remote Base Directory empty to use the vault name; if names differ across devices, set the same name everywhere and confirm."
  ),
  L(
    "先点「检查可否连接」，成功后再同步。",
    "Click “Check Connectivity” first, then sync."
  ),
  L(
    "第二台设备先建一个同名空库，按同样方式配置后同步，把内容拉下来。",
    "On a second device, create an empty vault with the same name, configure it the same way, and sync to pull everything down."
  ),
  L(
    "单个文件需小于 100 MB：在 Remotely Save 里把「跳过大文件」阈值设在 100 MB 以下。",
    "Files must be under 100 MB: set Remotely Save's “Skip Large Files” threshold below 100 MB."
  ),
]

export const WEBDAV_CLIENTS: WebdavClientGuide[] = [
  {
    id: "finder",
    name: L("macOS Finder", "macOS Finder"),
    steps: [
      L(
        "在 Finder 菜单栏选择「前往 → 连接服务器…」（⌘K）。",
        "In Finder, choose Go → Connect to Server… (⌘K)."
      ),
      L(
        "服务器地址填 {url}，点「连接」。",
        "Enter {url} as the server address and click Connect."
      ),
      L(
        "选择「注册用户」，名称填 {username}，密码填设备专用密码。",
        "Choose “Registered User”, name {username}, and a device password."
      ),
    ],
    note: L(
      "Finder 会写入 ._ 开头的隐藏文件。大量照片或大文件建议用网页上传，更快也更稳。",
      "Finder writes hidden ._ files. For many photos or big files, the web uploader is faster and steadier."
    ),
  },
  {
    id: "windows",
    name: L("Windows 资源管理器", "Windows File Explorer"),
    steps: [
      L(
        "打开「此电脑」，点「映射网络驱动器」。",
        "Open This PC and click “Map network drive”."
      ),
      L(
        "文件夹填 {url}，勾选「使用其他凭据连接」。",
        "Folder: {url}. Tick “Connect using different credentials”."
      ),
      L(
        "输入用户名 {username} 和设备专用密码。",
        "Enter username {username} and a device password."
      ),
    ],
    note: L(
      "Windows 自带的 WebDAV 客户端默认单文件上限约 50 MB（注册表 FileSizeLimitInBytes 可调）。",
      "Windows' built-in WebDAV client caps single files at about 50 MB by default (FileSizeLimitInBytes in the registry)."
    ),
  },
  {
    id: "ios",
    name: L("iPhone / iPad「文件」", "iPhone / iPad Files"),
    steps: [
      L(
        "打开「文件」App，点右上角「…」，选择「连接服务器」。",
        "Open Files, tap “…” at the top right and choose “Connect to Server”."
      ),
      L(
        "服务器填 {url}，选择「注册用户」。",
        "Server: {url}. Choose “Registered User”."
      ),
      L(
        "用户名 {username}，密码填设备专用密码。",
        "Username {username}, password: a device password."
      ),
    ],
    note: L(
      "Readdle Documents 等 App 选择「添加连接 → WebDAV 服务器」，填同样的信息即可。",
      "In apps such as Readdle Documents, choose Add Connection → WebDAV Server with the same details."
    ),
  },
  {
    id: "android",
    name: L("Android（Cx / Solid Explorer）", "Android (Cx / Solid Explorer)"),
    steps: [
      L(
        "Cx 文件管理器：网络 → 新位置 → WebDAV；Solid Explorer：＋ → 新建云连接 → WebDAV。",
        "Cx File Explorer: Network → New location → WebDAV. Solid Explorer: + → New cloud connection → WebDAV."
      ),
      L(
        "地址填 {url}（HTTPS，端口 443）。",
        "Address: {url} (HTTPS, port 443)."
      ),
      L(
        "填写用户名 {username} 和设备专用密码。",
        "Enter username {username} and a device password."
      ),
    ],
  },
  {
    id: "rclone",
    name: L("rclone", "rclone"),
    steps: [
      L(
        "把下面命令里的 DEVICE_PASSWORD 换成设备专用密码后执行。",
        "Replace DEVICE_PASSWORD below with a device password and run it."
      ),
      L(
        "vendor 用 other；之后可以 ls、copy、sync 或 mount。",
        "Use vendor other; then ls, copy, sync or mount."
      ),
    ],
    code: ({ url, username }) =>
      [
        `rclone config create davflare webdav url=${url} vendor=other user=${username} pass="$(rclone obscure 'DEVICE_PASSWORD')"`,
        "rclone ls davflare:",
        "rclone copy ./Photos davflare:Photos --progress",
      ].join("\n"),
  },
  {
    id: "obsidian",
    name: L("Obsidian（Remotely Save）", "Obsidian (Remotely Save)"),
    steps: OBSIDIAN_TIPS,
  },
  {
    id: "legado",
    name: L("阅读（Legado）", "Legado"),
    steps: [
      L(
        "我的 → 备份与恢复 → WebDAV 设置。",
        "My → Backup & restore → WebDAV settings."
      ),
      L(
        "服务器地址 {url}，账号 {username}，密码填设备专用密码。",
        "Server {url}, account {username}, password: a device password."
      ),
      L("点「备份」测试连接。", "Tap Backup to test the connection."),
    ],
  },
]
