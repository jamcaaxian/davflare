import { defineMessages } from "@/lib/i18n/core"

// TODO(wave2:shares): share dialog, share list, landing preview copy.
export const sharesMessages = defineMessages({
  title: { zh: "分享链接", en: "Shared links" },
  description: {
    zh: "你创建的所有分享链接：有效期、提取码和访问情况都在这里管理。",
    en: "Every link you've shared — manage expiry, access codes and revocation here.",
  },
  share: { zh: "分享", en: "Share" },
})
