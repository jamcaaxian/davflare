import { ClipboardPasteIcon } from "lucide-react"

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
