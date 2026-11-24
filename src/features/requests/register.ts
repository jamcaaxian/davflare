import { InboxIcon } from "lucide-react"

import { registerFileAction } from "@/lib/file-actions"

import { openCollectDialog } from "./index"

/** Folders only: an upload-only link that drops files straight into this folder. */
registerFileAction({
  id: "requests.collect",
  group: "share",
  label: "requests.collectHere",
  icon: InboxIcon,
  order: 30,
  surfaces: ["context", "selection"],
  when: ({ items }) => items.length === 1 && items[0]!.isDir,
  run: ({ items }) => openCollectDialog(items[0]!.key),
})
