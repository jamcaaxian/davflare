import {
  ArrowUpRightIcon,
  CopyIcon,
  FilePlus2Icon,
  FolderInputIcon,
  FolderPlusIcon,
  InfoIcon,
  LinkIcon,
  PencilLineIcon,
  PinIcon,
  TextCursorInputIcon,
  Trash2Icon,
  XCircleIcon,
} from "lucide-react"
import { toast } from "sonner"

import { registerCommand } from "@/lib/commands"
import { registerFileAction } from "@/lib/file-actions"
import { translate } from "@/lib/i18n"
import { appOrigin, fileUrl } from "@/lib/paths"

import {
  confirmDeletePermanently,
  openCopyDialog,
  openInspector,
  openMoveDialog,
  openNewFolderDialog,
  openRenameDialog,
  openTextFileDialog,
} from "./components/dialogs/store"
import { currentFolder, openItem } from "./model/navigation"
import { currentUser, trashItems } from "./model/operations"
import { isPinned, isShiftHeld, usePins } from "./model/stores"

const isMac =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)
const single = ({ items }: { items: readonly unknown[] }) => items.length === 1

async function copyText(text: string, message: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(message)
  } catch {
    toast.error(translate("common.unknownError"))
  }
}

/* create ---------------------------------------------------------------------------------------- */

registerFileAction({
  id: "files.new-folder",
  group: "create",
  label: "files.newFolder",
  icon: FolderPlusIcon,
  shortcut: isMac ? "⇧⌘N" : "Ctrl+Shift+N",
  order: 30,
  surfaces: ["create"],
  run: ({ folder }) => openNewFolderDialog(folder),
})

registerFileAction({
  id: "files.new-text",
  group: "create",
  label: "files.newTextFile",
  icon: FilePlus2Icon,
  order: 40,
  surfaces: ["create"],
  run: ({ folder }) => openTextFileDialog(folder),
})

/* open ------------------------------------------------------------------------------------------ */

registerFileAction({
  id: "files.open",
  group: "open",
  label: ({ items }, t) =>
    items[0]?.isDir ? t("files.openFolder") : t("files.open"),
  icon: ArrowUpRightIcon,
  order: 10,
  surfaces: ["context"],
  when: single,
  run: ({ items }) => openItem(items[0]),
})

/* organize -------------------------------------------------------------------------------------- */

registerFileAction({
  id: "files.rename",
  group: "organize",
  label: "common.rename",
  icon: PencilLineIcon,
  shortcut: "F2",
  order: 10,
  surfaces: ["context", "selection"],
  when: single,
  run: ({ items }) => openRenameDialog(items[0]),
})

registerFileAction({
  id: "files.move",
  group: "organize",
  label: "files.moveTo",
  icon: FolderInputIcon,
  order: 20,
  primary: true,
  run: ({ items, folder }) => openMoveDialog(items, folder),
})

registerFileAction({
  id: "files.copy",
  group: "organize",
  label: "files.copyTo",
  icon: CopyIcon,
  order: 30,
  run: ({ items, folder }) => openCopyDialog(items, folder),
})

registerFileAction({
  id: "files.pin",
  group: "organize",
  label: ({ items }, t) =>
    isPinned(currentUser(), items[0]?.key ?? "")
      ? t("files.unpin")
      : t("files.pin"),
  icon: PinIcon,
  order: 40,
  surfaces: ["context"],
  when: ({ items }) => items.length === 1 && items[0].isDir,
  run: ({ items }) => usePins.getState().toggle(currentUser(), items[0].key),
})

/* info ------------------------------------------------------------------------------------------ */

registerFileAction({
  id: "files.info",
  group: "info",
  label: "files.getInfo",
  icon: InfoIcon,
  shortcut: isMac ? "⌘I" : "Ctrl+I",
  order: 10,
  when: single,
  run: ({ items }) => openInspector(items[0]),
})

registerFileAction({
  id: "files.copy-path",
  group: "info",
  label: "files.copyPath",
  icon: TextCursorInputIcon,
  order: 20,
  surfaces: ["context"],
  run: ({ items }) =>
    copyText(
      items.map((item) => `/${item.key}`).join("\n"),
      translate("files.pathCopied")
    ),
})

registerFileAction({
  id: "files.copy-webdav",
  group: "info",
  label: "files.copyWebdavLink",
  icon: LinkIcon,
  order: 30,
  surfaces: ["context"],
  run: ({ items }) =>
    copyText(
      items
        .map(
          (item) =>
            new URL(fileUrl(item.key) + (item.isDir ? "/" : ""), appOrigin())
              .href
        )
        .join("\n"),
      translate("files.linkCopied")
    ),
})

/* danger ---------------------------------------------------------------------------------------- */

registerFileAction({
  id: "files.trash",
  group: "danger",
  label: "files.moveToTrash",
  icon: Trash2Icon,
  shortcut: isMac ? "⌘⌫" : "Del",
  order: 10,
  variant: "destructive",
  primary: true,
  // ⇧ while choosing it skips the trash (with a confirmation), like Finder's "Delete Immediately".
  run: ({ items }) =>
    isShiftHeld() ? confirmDeletePermanently(items) : void trashItems(items),
})

registerFileAction({
  id: "files.delete-permanently",
  group: "danger",
  label: "files.deletePermanently",
  icon: XCircleIcon,
  shortcut: isMac ? "⇧⌘⌫" : "Shift+Del",
  order: 20,
  variant: "destructive",
  surfaces: ["selection"],
  run: ({ items }) => confirmDeletePermanently(items),
})

/* palette --------------------------------------------------------------------------------------- */

registerCommand({
  id: "files.new-folder",
  group: "actions",
  label: "files.newFolder",
  icon: FolderPlusIcon,
  keywords: ["new folder", "mkdir", "新建文件夹"],
  shortcut: isMac ? "⇧⌘N" : "Ctrl Shift N",
  run: () => openNewFolderDialog(currentFolder()),
})

registerCommand({
  id: "files.new-text",
  group: "actions",
  label: "files.newTextFile",
  icon: FilePlus2Icon,
  keywords: ["new file", "text", "note", "新建", "文本"],
  run: () => openTextFileDialog(currentFolder()),
})
