/**
 * Files — public surface for other features and the shell.
 * Everything else in this folder is private to the browser.
 */
export {
  folderQueryKey,
  folderQueryOptions,
  useFolder,
  mergeListPages,
} from "./hooks/use-folder"
export { sortItems, modifiedAt } from "./sort"
export { FileIcon, FolderGlyph, KIND_LABELS } from "./components/FileIcon"
export { ItemRow, ItemRowGroup } from "./components/ItemRow"
export { SelectionBar } from "./components/SelectionBar"

/** Shell mounts. */
export { FilesHost } from "./FilesHost"
export { QuickAccessNav } from "./components/QuickAccessNav"

/** Imperative entry points (dialogs, details, navigation). */
export {
  confirmDeletePermanently,
  openCopyDialog,
  openInspector,
  openMoveDialog,
  openNewFolderDialog,
  openRenameDialog,
  openTextFileDialog,
} from "./components/dialogs/store"
export {
  currentFolder,
  goToFolder,
  openItem,
  recordRecent,
  type FolderTarget,
} from "./model/navigation"
export { copyItems, moveItems, trashItems } from "./model/operations"
export { useDropTarget } from "./hooks/use-drop-target"
