import {
  ArrowDownUpIcon,
  DownloadIcon,
  FolderUpIcon,
  UploadIcon,
} from "lucide-react"

import { registerCommand } from "@/lib/commands"
import { registerFileAction } from "@/lib/file-actions"

import { downloadItems } from "./downloads"
import { openUploadPicker } from "./index"
import { openTransfersPanel } from "./transfers"

registerFileAction({
  id: "transfers.upload-files",
  group: "create",
  label: "transfers.uploadFiles",
  icon: UploadIcon,
  order: 10,
  surfaces: ["create", "toolbar"],
  primary: true,
  run: ({ folder }) => openUploadPicker({ folder }),
})

registerFileAction({
  id: "transfers.upload-folder",
  group: "create",
  label: "transfers.uploadFolder",
  icon: FolderUpIcon,
  order: 20,
  surfaces: ["create"],
  run: ({ folder }) => openUploadPicker({ folder, directory: true }),
})

registerFileAction({
  id: "transfers.download",
  group: "transfer",
  label: ({ items }, t) =>
    items.length === 1 && !items[0].isDir
      ? t("transfers.download")
      : t("transfers.downloadZip"),
  icon: DownloadIcon,
  order: 10,
  surfaces: ["context", "selection"],
  primary: true,
  when: ({ items }) => items.length > 0,
  run: ({ items, folder }) => downloadItems(items, folder),
})

registerCommand({
  id: "transfers.show",
  group: "actions",
  label: "transfers.cmdShowTransfers",
  icon: ArrowDownUpIcon,
  keywords: ["transfers", "uploads", "downloads", "传输", "上传", "下载"],
  run: ({ close }) => {
    close()
    openTransfersPanel()
  },
})
