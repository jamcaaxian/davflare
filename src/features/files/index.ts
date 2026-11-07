/**
 * Files — public surface for other features.
 *
 * TODO(wave2:files): selection model (click / ⌘ / ⇧ / marquee), keyboard (arrows in 2D, Enter,
 * F2, ⌫), drag & drop moves, rename/move/copy/delete/new-folder dialogs (register them as file
 * actions), inspector panel, global search, "Recent". Keep the exports below stable.
 */
export { folderQueryKey, folderQueryOptions, useFolder, mergeListPages } from "./hooks/use-folder"
export { sortItems, modifiedAt } from "./sort"
export { FileIcon, FolderGlyph, KIND_LABELS } from "./components/FileIcon"
