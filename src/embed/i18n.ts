import { defineMessages } from "@/lib/i18n/core"

/** Screens only the extension embed shows. */
export const embedMessages = defineMessages({
  invalidInstance: { zh: "实例地址无效", en: "Invalid instance URL" },
  grantTitle: {
    zh: "授权访问你的网盘实例",
    en: "Grant access to your instance",
  },
  grantBody: {
    zh: "网盘视图需要直接调用实例 API，请允许 Chrome 访问该地址。",
    en: "The drive view calls your instance's API directly, so Chrome needs permission to reach it.",
  },
  grantButton: { zh: "授权访问", en: "Grant access" },
  signInTitle: { zh: "登录网盘", en: "Sign in to your drive" },
  signInBody: {
    zh: "使用实例的 WebDAV 用户名和密码。登录后会与扩展的其他功能共用。",
    en: "Use your instance's WebDAV username and password. The extension's other features share them.",
  },
  connectFailed: {
    zh: "无法连接到 {instance}",
    en: "Couldn't reach {instance}",
  },
})
