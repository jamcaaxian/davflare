import { defineMessages } from "@/lib/i18n/core"

// TODO(wave2:shares-trash owner): trash copy.
export const trashMessages = defineMessages({
  title: { zh: "回收站", en: "Trash" },
  description: {
    zh: "删除的文件会先来到这里，可以随时恢复；超过保留期后自动清除。",
    en: "Deleted files land here first. Restore them any time until the retention period ends.",
  },
})
