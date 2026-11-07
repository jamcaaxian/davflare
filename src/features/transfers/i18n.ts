import { defineMessages } from "@/lib/i18n/core"

// TODO(wave2:transfers): queue, progress, errors, drop overlay copy.
export const transfersMessages = defineMessages({
  upload: { zh: "上传", en: "Upload" },
  uploadFiles: { zh: "上传文件", en: "Upload files" },
  uploadFolder: { zh: "上传文件夹", en: "Upload folder" },
  transfers: { zh: "传输", en: "Transfers" },
  notReady: {
    zh: "上传队列正在升级，马上就好。",
    en: "The upload queue is being upgraded — almost there.",
  },
})
