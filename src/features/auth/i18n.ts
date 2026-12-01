import { defineMessages } from "@/lib/i18n/core"

export const authMessages = defineMessages({
  title: { zh: "登录 Davflare", en: "Sign in to Davflare" },
  subtitle: {
    zh: "使用部署时设置的账号登录。",
    en: "Use the account you set up when deploying.",
  },
  tagline: {
    zh: "照片与文件，安放在你自己的 Cloudflare 上。",
    en: "Your photos and files, on your own Cloudflare.",
  },
  username: { zh: "用户名", en: "Username" },
  password: { zh: "密码", en: "Password" },
  showPassword: { zh: "显示密码", en: "Show password" },
  hidePassword: { zh: "隐藏密码", en: "Hide password" },
  signIn: { zh: "登录", en: "Sign in" },
  signingIn: { zh: "正在登录…", en: "Signing in…" },
  invalidCredentials: {
    zh: "用户名或密码不正确。",
    en: "That username and password don't match.",
  },
  rateLimited: {
    zh: "尝试次数过多，请一分钟后再试。",
    en: "Too many attempts. Try again in a minute.",
  },
  notConfigured: {
    zh: "服务器尚未设置 WEBDAV_USERNAME / WEBDAV_PASSWORD。",
    en: "The server has no WEBDAV_USERNAME / WEBDAV_PASSWORD configured.",
  },
  orDivider: { zh: "或", en: "or" },
  passkeySignIn: { zh: "使用通行密钥登录", en: "Sign in with a passkey" },
  passkeyWaiting: {
    zh: "请在弹出的窗口中确认…",
    en: "Confirm in the system prompt…",
  },
  passkeyInvalid: {
    zh: "没能验证这个通行密钥。它可能已被删除，或属于另一个域名；请改用密码登录。",
    en: "That passkey couldn't be verified. It may have been deleted or belong to another domain; sign in with your password instead.",
  },
  passkeyCancelled: {
    zh: "已取消通行密钥登录。",
    en: "Passkey sign-in was cancelled.",
  },
  upgrading: { zh: "正在恢复你的登录…", en: "Restoring your sign-in…" },
  footer: { zh: "WebDAV · R2 · Workers", en: "WebDAV · R2 · Workers" },
})
