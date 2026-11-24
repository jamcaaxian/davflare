import { ClipboardPasteIcon } from "lucide-react"

import { currentFolder } from "@/features/files"
import { registerCommand } from "@/lib/commands"
import { registerFileAction } from "@/lib/file-actions"

import { openPasteDialog } from "./index"

/** In the "New" menu: paste some text, get a link. */
registerFileAction({
  id: "paste.quick",
  group: "create",
  label: "paste.title",
  icon: ClipboardPasteIcon,
  order: 50,
  surfaces: ["create"],
  run: ({ folder }) => openPasteDialog(folder),
})

/** ⌘K: paste into the folder on screen (the root outside the file browser). */
registerCommand({
  id: "paste.quick",
  group: "actions",
  label: "paste.title",
  icon: ClipboardPasteIcon,
  keywords: ["paste", "text", "share", "粘贴", "文本", "快传"],
  run: () => openPasteDialog(currentFolder()),
})
