import { defineMessages } from "@/lib/i18n/core"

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
      [Number(folders) ? `${folders} 个文件夹` : "", Number(files) ? `${files} 个文件` : ""]
        .filter(Boolean)
        .join("，") || "空",
    en: ({ folders, files }) =>
      [
        Number(folders) ? `${folders} ${Number(folders) === 1 ? "folder" : "folders"}` : "",
        Number(files) ? `${files} ${Number(files) === 1 ? "file" : "files"}` : "",
      ]
        .filter(Boolean)
        .join(", ") || "Empty",
  },
  loadingMore: { zh: "正在加载更多…", en: "Loading more…" },
  sectionFolders: { zh: "文件夹", en: "Folders" },
  sectionFiles: { zh: "文件", en: "Files" },
  folder: { zh: "文件夹", en: "Folder" },
  newFolder: { zh: "新建文件夹", en: "New folder" },
  openFolder: { zh: "打开文件夹", en: "Open folder" },
  itemActions: { zh: "更多操作", en: "More actions" },
  recentTitle: { zh: "最近", en: "Recent" },
  recentDescription: {
    zh: "你最近打开和上传的文件会出现在这里。",
    en: "Files you recently opened or uploaded show up here.",
  },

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
