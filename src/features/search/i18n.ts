import { defineMessages } from "@/lib/i18n/core"

export const searchMessages = defineMessages({
  files: { zh: "文件", en: "Files" },
  groupFiles: { zh: "文件", en: "Files" },
  seeAll: {
    zh: "查看「{query}」的全部结果",
    en: "See all results for “{query}”",
  },
  title: { zh: "搜索", en: "Search" },
  resultsFor: { zh: "“{query}” 的搜索结果", en: "Results for “{query}”" },
  placeholder: { zh: "搜索文件名", en: "Search file names" },
  scopeHere: { zh: "在「{folder}」中", en: "In {folder}" },
  scopeAll: { zh: "全部文件", en: "All files" },
  scope: { zh: "搜索范围", en: "Search in" },
  filterLabel: { zh: "按类型筛选", en: "Filter by kind" },
  filterAll: { zh: "全部", en: "All" },
  filterFolders: { zh: "文件夹", en: "Folders" },
  filterImages: { zh: "图片", en: "Images" },
  filterVideos: { zh: "视频", en: "Videos" },
  filterAudio: { zh: "音频", en: "Audio" },
  filterDocuments: { zh: "文档", en: "Documents" },
  filterArchives: { zh: "压缩包", en: "Archives" },
  filterCode: { zh: "代码", en: "Code" },
  filterOther: { zh: "其他", en: "Other" },
  noResultsTitle: { zh: "没有找到匹配的文件", en: "No matching files" },
  noResultsDescription: {
    zh: "换个关键词试试，或者在全部文件中搜索。",
    en: "Try another word, or search all files.",
  },
  noFilteredResults: {
    zh: "这个类别里没有结果。",
    en: "Nothing in this category.",
  },
  searching: { zh: "正在搜索…", en: "Searching…" },
  searchEverywhere: { zh: "在全部文件中搜索", en: "Search all files" },
  errorTitle: { zh: "搜索没有完成", en: "Search didn't finish" },
  errorDescription: {
    zh: "连接出了点问题，再试一次。",
    en: "Something went wrong — try again.",
  },
  folder: { zh: "文件夹", en: "Folder" },
  loadingMore: { zh: "正在加载更多结果…", en: "Loading more results…" },
  endOfResults: { zh: "已经是全部结果了", en: "That's everything" },
  clear: { zh: "清除搜索", en: "Clear search" },
  showInFolder: { zh: "在文件夹中显示", en: "Show in folder" },
  inRoot: { zh: "全部文件", en: "All files" },
  resultCount: {
    zh: ({ count, more }) => `${count}${more ? "+" : ""} 个结果`,
    en: ({ count, more }) =>
      `${count}${more ? "+" : ""} ${Number(count) === 1 && !more ? "result" : "results"}`,
  },
})
