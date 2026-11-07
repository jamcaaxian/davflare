import { defineMessages } from "@/lib/i18n/core"

// TODO(wave2:settings): copy for features, access tokens, sessions, passkeys, integrations, setup.
export const settingsMessages = defineMessages({
  title: { zh: "设置", en: "Settings" },
  description: {
    zh: "外观、功能开关、访问令牌与集成。",
    en: "Appearance, features, access tokens and integrations.",
  },
  sectionAppearance: { zh: "外观", en: "Appearance" },
  sectionFeatures: { zh: "功能", en: "Features" },
  sectionAccess: { zh: "访问令牌", en: "Access tokens" },
  sectionSessions: { zh: "登录与安全", en: "Sign-in & security" },
  sectionWebdav: { zh: "WebDAV", en: "WebDAV" },
  sectionIntegrations: { zh: "集成", en: "Integrations" },

  theme: { zh: "主题", en: "Theme" },
  themeHint: {
    zh: "跟随系统时会随 macOS / iOS / Windows 的外观自动切换。",
    en: "System follows your device's light or dark appearance automatically.",
  },
  language: { zh: "语言", en: "Language" },
  languageHint: { zh: "界面文字与日期格式。", en: "Interface text and date formats." },
  density: { zh: "文件密度", en: "File density" },
  densityHint: {
    zh: "紧凑模式在同一屏放下更多文件。",
    en: "Compact fits more files on screen.",
  },
  sectionPending: {
    zh: "这部分设置正在搬到新界面。",
    en: "These settings are moving to the new interface.",
  },
  setupTitle: { zh: "部署检查", en: "Setup check" },
  setupDescription: {
    zh: "逐项确认 R2、WebDAV、功能开关、站点域名和 MCP 是否就绪。",
    en: "Check R2, WebDAV, feature switches, the sites domain and MCP one by one.",
  },
})
