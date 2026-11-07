import { defineMessages } from "@/lib/i18n/core"

// TODO(wave2:shares): file request (collect) copy.
export const requestsMessages = defineMessages({
  title: { zh: "文件收集", en: "File requests" },
  description: {
    zh: "生成一个只能上传的链接，让别人把文件直接传进你指定的文件夹。",
    en: "Create upload-only links so others can drop files straight into a folder of yours.",
  },
  create: { zh: "收集文件", en: "Request files" },
})
