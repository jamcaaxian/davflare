import { defineMessages } from "@/lib/i18n/core"

const count = (vars: Record<string, string | number>) => Number(vars.count)
const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`

export const filesMessages = defineMessages({
  root: { zh: "全部文件", en: "All files" },
  emptyTitle: { zh: "这个文件夹还是空的", en: "This folder is empty" },
  emptyDescription: {
    zh: "把文件或文件夹拖到这里，或者点「上传」。",
    en: "Drag files or folders here, or use Upload.",
  },
  errorTitle: { zh: "无法打开这个文件夹", en: "Couldn't open this folder" },
  errorDescription: {
    zh: "加载时出了问题。文件都还在，稍后重试即可。",
    en: "Something went wrong while loading. Your files are safe — try again.",
  },
  notFoundTitle: { zh: "文件夹不存在", en: "This folder doesn't exist" },
  notFoundDescription: {
    zh: "它可能已被移动、重命名或删除。",
    en: "It may have been moved, renamed or deleted.",
  },
  goToRoot: { zh: "回到全部文件", en: "Go to all files" },
  view: { zh: "显示方式", en: "View" },
  viewGrid: { zh: "图标", en: "Icons" },
  viewList: { zh: "列表", en: "List" },
  viewPhotos: { zh: "照片墙", en: "Photos" },
  viewOptions: { zh: "显示选项", en: "View options" },
  sortBy: { zh: "排序方式", en: "Sort by" },
  sortName: { zh: "名称", en: "Name" },
  sortSize: { zh: "大小", en: "Size" },
  sortModified: { zh: "修改时间", en: "Date modified" },
  sortType: { zh: "类型", en: "Kind" },
  ascending: { zh: "升序", en: "Ascending" },
  descending: { zh: "降序", en: "Descending" },
  density: { zh: "密度", en: "Density" },
  densityComfortable: { zh: "宽松", en: "Comfortable" },
  densityCompact: { zh: "紧凑", en: "Compact" },
  summary: {
    zh: ({ folders, files }) =>
      [
        Number(folders) ? `${folders} 个文件夹` : "",
        Number(files) ? `${files} 个文件` : "",
      ]
        .filter(Boolean)
        .join("，") || "空",
    en: ({ folders, files }) =>
      [
        Number(folders)
          ? `${folders} ${Number(folders) === 1 ? "folder" : "folders"}`
          : "",
        Number(files)
          ? `${files} ${Number(files) === 1 ? "file" : "files"}`
          : "",
      ]
        .filter(Boolean)
        .join(", ") || "Empty",
  },
  loadingMore: { zh: "正在加载更多…", en: "Loading more…" },
  sectionFolders: { zh: "文件夹", en: "Folders" },
  sectionFiles: { zh: "文件", en: "Files" },
  sectionPhotos: { zh: "照片与文件", en: "Photos & files" },
  itemsLabel: { zh: "文件和文件夹", en: "Files and folders" },
  folder: { zh: "文件夹", en: "Folder" },
  itemCount: {
    zh: (vars) => `${count(vars)} 项`,
    en: (vars) => plural(count(vars), "item", "items"),
  },
  emptyFolder: { zh: "空文件夹", en: "Empty" },
  openFolder: { zh: "打开文件夹", en: "Open folder" },
  itemActions: { zh: "更多操作", en: "More actions" },
  selectItem: { zh: "选择", en: "Select" },

  /* actions */
  open: { zh: "打开", en: "Open" },
  newFolder: { zh: "新建文件夹", en: "New folder" },
  newTextFile: { zh: "新建文本文件", en: "New text file" },
  moveTo: { zh: "移动到…", en: "Move to…" },
  copyTo: { zh: "复制到…", en: "Copy to…" },
  moveToTrash: { zh: "移到回收站", en: "Move to Trash" },
  deletePermanently: { zh: "永久删除", en: "Delete permanently" },
  getInfo: { zh: "显示详情", en: "Get info" },
  copyPath: { zh: "复制路径", en: "Copy path" },
  copyWebdavLink: { zh: "复制 WebDAV 链接", en: "Copy WebDAV link" },
  pin: { zh: "固定到快捷访问", en: "Pin to Quick Access" },
  unpin: { zh: "从快捷访问移除", en: "Remove from Quick Access" },
  quickAccess: { zh: "快捷访问", en: "Quick access" },
  goUp: { zh: "上一级文件夹", en: "Enclosing folder" },

  /* selection */
  selectedCount: {
    zh: (vars) => `已选择 ${count(vars)} 项`,
    en: (vars) => `${count(vars)} selected`,
  },
  clearSelection: { zh: "取消选择", en: "Clear selection" },
  selectAll: { zh: "全选", en: "Select all" },
  selectionActions: { zh: "所选项目的操作", en: "Actions for the selection" },

  /* name dialog */
  newFolderTitle: { zh: "新建文件夹", en: "New folder" },
  newFolderDescription: { zh: "在「{folder}」中创建", en: "Inside {folder}" },
  newFolderPlaceholder: { zh: "未命名文件夹", en: "Untitled folder" },
  create: { zh: "创建", en: "Create" },
  renameTitle: { zh: "重命名", en: "Rename" },
  nameLabel: { zh: "名称", en: "Name" },
  nameEmpty: { zh: "请输入名称。", en: "Enter a name." },
  nameSlash: { zh: "名称里不能有 “/”。", en: "Names can't contain “/”." },
  nameDots: {
    zh: "不能使用 “.” 或 “..” 作为名称。",
    en: "“.” and “..” can't be used as names.",
  },
  nameTaken: {
    zh: "这里已经有同名的项目了。",
    en: "Something here already has that name.",
  },
  nameTooLong: { zh: "名称太长了。", en: "That name is too long." },
  extensionChange: {
    zh: "扩展名会从 “{from}” 改为 “{to}”，文件可能无法正常打开。",
    en: "The extension changes from “{from}” to “{to}”; the file may not open as before.",
  },

  /* text file */
  newTextTitle: { zh: "新建文本文件", en: "New text file" },
  textPlaceholder: { zh: "在这里写点什么…", en: "Start typing…" },
  fileNameLabel: { zh: "文件名", en: "File name" },
  defaultTextName: { zh: "未命名.txt", en: "Untitled.txt" },
  saving: { zh: "正在保存…", en: "Saving…" },
  textSaved: { zh: "已保存「{name}」", en: "Saved “{name}”" },
  characters: {
    zh: (vars) => `${count(vars)} 个字符`,
    en: (vars) => plural(count(vars), "character", "characters"),
  },

  /* folder picker */
  moveTitle: {
    zh: (vars) =>
      count(vars) === 1 ? `移动「${vars.name}」` : `移动 ${count(vars)} 项`,
    en: (vars) =>
      count(vars) === 1 ? `Move “${vars.name}”` : `Move ${count(vars)} items`,
  },
  copyTitle: {
    zh: (vars) =>
      count(vars) === 1 ? `复制「${vars.name}」` : `复制 ${count(vars)} 项`,
    en: (vars) =>
      count(vars) === 1 ? `Copy “${vars.name}”` : `Copy ${count(vars)} items`,
  },
  pickerDescription: {
    zh: "选择目标文件夹",
    en: "Choose a destination folder",
  },
  moveHere: { zh: "移到这里", en: "Move here" },
  copyHere: { zh: "复制到这里", en: "Copy here" },
  currentLocation: { zh: "当前位置", en: "Current location" },
  newFolderInside: { zh: "在这里新建文件夹", en: "New folder here" },
  loadingFolders: { zh: "正在读取文件夹…", en: "Loading folders…" },
  noSubfolders: { zh: "没有子文件夹", en: "No subfolders" },
  subfolders: { zh: "子文件夹", en: "Subfolders" },
  cannotMoveIntoSelf: {
    zh: "不能把文件夹移动到它自己或它的子文件夹里。",
    en: "A folder can't move into itself or one of its subfolders.",
  },

  /* delete */
  deleteTitle: {
    zh: (vars) =>
      count(vars) === 1
        ? `永久删除「${vars.name}」？`
        : `永久删除 ${count(vars)} 项？`,
    en: (vars) =>
      count(vars) === 1
        ? `Delete “${vars.name}” permanently?`
        : `Delete ${count(vars)} items permanently?`,
  },
  deleteDescription: {
    zh: "此操作不能撤销，项目不会进入回收站。",
    en: "This can't be undone — these items won't go to the Trash.",
  },
  deleteConfirm: { zh: "永久删除", en: "Delete permanently" },

  /* toasts */
  undo: { zh: "撤销", en: "Undo" },
  trashed: {
    zh: (vars) =>
      count(vars) === 1
        ? `「${vars.name}」已移到回收站`
        : `${count(vars)} 项已移到回收站`,
    en: (vars) =>
      count(vars) === 1
        ? `“${vars.name}” moved to Trash`
        : `${count(vars)} items moved to Trash`,
  },
  restored: {
    zh: (vars) =>
      count(vars) === 1 ? `已恢复「${vars.name}」` : `已恢复 ${count(vars)} 项`,
    en: (vars) =>
      count(vars) === 1
        ? `Restored “${vars.name}”`
        : `Restored ${count(vars)} items`,
  },
  restoreFailed: {
    zh: "没能恢复，请到回收站中手动恢复。",
    en: "Couldn't restore — use the Trash instead.",
  },
  deleted: {
    zh: (vars) =>
      count(vars) === 1
        ? `已永久删除「${vars.name}」`
        : `已永久删除 ${count(vars)} 项`,
    en: (vars) =>
      count(vars) === 1
        ? `Deleted “${vars.name}”`
        : `Deleted ${count(vars)} items`,
  },
  moved: {
    zh: (vars) =>
      count(vars) === 1
        ? `已移动到「${vars.folder}」`
        : `已将 ${count(vars)} 项移动到「${vars.folder}」`,
    en: (vars) =>
      count(vars) === 1
        ? `Moved to ${vars.folder}`
        : `Moved ${count(vars)} items to ${vars.folder}`,
  },
  copied: {
    zh: (vars) =>
      count(vars) === 1
        ? `已复制到「${vars.folder}」`
        : `已将 ${count(vars)} 项复制到「${vars.folder}」`,
    en: (vars) =>
      count(vars) === 1
        ? `Copied to ${vars.folder}`
        : `Copied ${count(vars)} items to ${vars.folder}`,
  },
  partialFailure: {
    zh: (vars) => `${count(vars)} 项未能完成：${vars.names}`,
    en: (vars) =>
      `${plural(count(vars), "item", "items")} failed: ${vars.names}`,
  },
  conflict: {
    zh: "「{name}」在目标位置已存在。",
    en: "“{name}” already exists there.",
  },
  pathCopied: { zh: "路径已复制", en: "Path copied" },
  linkCopied: { zh: "链接已复制", en: "Link copied" },
  clipboardCut: {
    zh: (vars) => `已剪切 ${count(vars)} 项 · 到目标文件夹按 ⌘V 粘贴`,
    en: (vars) => `Cut ${plural(count(vars), "item", "items")} · paste with ⌘V`,
  },
  clipboardCopied: {
    zh: (vars) => `已复制 ${count(vars)} 项 · 到目标文件夹按 ⌘V 粘贴`,
    en: (vars) =>
      `Copied ${plural(count(vars), "item", "items")} · paste with ⌘V`,
  },
  pastedImageName: { zh: "粘贴的图片", en: "Pasted image" },
  working: {
    zh: (vars) => `正在处理 ${count(vars)} 项…`,
    en: (vars) => `Working on ${plural(count(vars), "item", "items")}…`,
  },

  /* drag & drop */
  dropTitle: { zh: "松开即可上传", en: "Drop to upload" },
  dropDestination: { zh: "上传到「{folder}」", en: "Into {folder}" },
  dropHint: {
    zh: "支持多个文件和整个文件夹",
    en: "Files and whole folders are welcome",
  },
  dragCount: {
    zh: (vars) => `${count(vars)} 项`,
    en: (vars) => plural(count(vars), "item", "items"),
  },

  /* inspector */
  details: { zh: "详情", en: "Details" },
  closeDetails: { zh: "关闭详情", en: "Close details" },
  showDetails: { zh: "显示详情面板", en: "Show details" },
  hideDetails: { zh: "隐藏详情面板", en: "Hide details" },
  kind: { zh: "类型", en: "Kind" },
  size: { zh: "大小", en: "Size" },
  modified: { zh: "修改时间", en: "Modified" },
  uploaded: { zh: "上传时间", en: "Uploaded" },
  where: { zh: "位置", en: "Where" },
  contentType: { zh: "MIME 类型", en: "MIME type" },
  etag: { zh: "ETag", en: "ETag" },
  contains: { zh: "包含", en: "Contains" },
  totalSize: { zh: "总大小", en: "Total size" },
  noSelectionTitle: { zh: "没有选中的项目", en: "Nothing selected" },
  noSelectionHint: {
    zh: "选择文件或文件夹即可查看详情。",
    en: "Select a file or folder to see its details.",
  },
  copyValue: { zh: "复制", en: "Copy" },

  /* breadcrumbs */
  showSubfolders: { zh: "显示「{name}」中的文件夹", en: "Folders in {name}" },

  /* recent */
  recentTitle: { zh: "最近", en: "Recent" },
  recentDescription: {
    zh: "你最近打开过的文件和文件夹。记录只保存在这台设备上。",
    en: "Files and folders you opened lately. History stays on this device.",
  },
  recentEmptyTitle: { zh: "还没有最近记录", en: "Nothing here yet" },
  recentEmptyDescription: {
    zh: "打开文件或文件夹后，它们会出现在这里，方便回来。",
    en: "Open a file or folder and it shows up here for a quick return.",
  },
  today: { zh: "今天", en: "Today" },
  yesterday: { zh: "昨天", en: "Yesterday" },
  thisWeek: { zh: "本周早些时候", en: "Earlier this week" },
  earlier: { zh: "更早", en: "Earlier" },
  clearRecent: { zh: "清除记录", en: "Clear history" },
  removeFromRecent: { zh: "从最近中移除", en: "Remove from Recent" },
  showInFolder: { zh: "在文件夹中显示", en: "Show in folder" },

  /* shortcuts */
  shortcutsTitle: { zh: "键盘快捷键", en: "Keyboard shortcuts" },

  kindFolder: { zh: "文件夹", en: "Folder" },
  kindImage: { zh: "图片", en: "Image" },
  kindVideo: { zh: "视频", en: "Video" },
  kindAudio: { zh: "音频", en: "Audio" },
  kindPdf: { zh: "PDF 文档", en: "PDF document" },
  kindDoc: { zh: "文档", en: "Document" },
  kindSheet: { zh: "表格", en: "Spreadsheet" },
  kindSlides: { zh: "演示文稿", en: "Presentation" },
  kindArchive: { zh: "压缩包", en: "Archive" },
  kindCode: { zh: "代码", en: "Code" },
  kindText: { zh: "文本", en: "Text" },
  kindFont: { zh: "字体", en: "Font" },
  kindOther: { zh: "文件", en: "File" },
})
