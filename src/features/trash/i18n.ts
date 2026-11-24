import { defineMessages } from "@/lib/i18n/core"

export const trashMessages = defineMessages({
  title: { zh: "回收站", en: "Trash" },
  description: {
    zh: "删除的文件会先来到这里，可以随时恢复；超过保留期后自动清除。",
    en: "Deleted files land here first. Restore them any time until the retention period ends.",
  },
  searchPlaceholder: { zh: "搜索回收站…", en: "Search the trash…" },
  emptyTrash: { zh: "清空回收站", en: "Empty trash" },
  emptyTitle: { zh: "回收站是空的", en: "The trash is empty" },
  emptyBody: {
    zh: "删除的文件会先放在这里，{days} 天内都可以还原。",
    en: "Deleted files wait here for {days} days before they're gone for good.",
  },
  emptyBodyKept: {
    zh: "删除的文件会先放在这里，随时可以还原。",
    en: "Deleted files wait here until you restore or remove them.",
  },
  noMatches: { zh: "没有匹配的项目", en: "Nothing matches" },
  loadFailed: { zh: "回收站加载失败", en: "Couldn't load the trash" },
  today: { zh: "今天", en: "Today" },
  yesterday: { zh: "昨天", en: "Yesterday" },
  from: { zh: "来自 {path}", en: "From {path}" },
  fromRoot: { zh: "全部文件", en: "All files" },
  purgeDays: {
    zh: ({ count }) => `还剩 ${count} 天自动清除`,
    en: ({ count }) =>
      `Deleted automatically in ${count} ${Number(count) === 1 ? "day" : "days"}`,
  },
  purgeSoon: { zh: "即将自动清除", en: "Deleted automatically soon" },
  pending: { zh: "处理中", en: "Still moving" },
  pendingHint: {
    zh: "这一项还在移入回收站，或中途被打断了；仍然可以还原。",
    en: "This item is still being moved here, or was interrupted. You can still restore it.",
  },
  restore: { zh: "还原", en: "Restore" },
  restoring: { zh: "正在还原…", en: "Restoring…" },
  restored: {
    zh: ({ count, name }) =>
      Number(count) === 1 ? `已还原「${name}」` : `已还原 ${count} 项`,
    en: ({ count, name }) =>
      Number(count) === 1 ? `Restored “${name}”` : `Restored ${count} items`,
  },
  showInFiles: { zh: "在文件中显示", en: "Show in Files" },
  conflict: {
    zh: "「{name}」的原位置已经有同名文件，没有还原。请先重命名或移走那个文件。",
    en: "Couldn't restore “{name}”: something with the same name is already in its folder. Rename or move that first.",
  },
  restoreFailed: {
    zh: "没能还原「{name}」{reason}",
    en: "Couldn't restore “{name}”{reason}",
  },
  deleteForever: { zh: "永久删除", en: "Delete forever" },
  deleteTitle: { zh: "永久删除「{name}」？", en: "Delete “{name}” forever?" },
  deleteBody: {
    zh: "这一项会被彻底删除，无法恢复。",
    en: "It will be removed for good. This can't be undone.",
  },
  deleted: { zh: "已永久删除", en: "Deleted forever" },
  emptyConfirmTitle: { zh: "清空回收站？", en: "Empty the trash?" },
  emptyConfirmBody: {
    zh: ({ count, size }) =>
      `回收站里的 ${count} 项（共 ${size}）会被彻底删除，无法恢复。`,
    en: ({ count, size }) =>
      `All ${count} ${Number(count) === 1 ? "item" : "items"} (${size}) will be deleted for good. This can't be undone.`,
  },
  emptied: { zh: "回收站已清空", en: "Trash emptied" },
  summary: {
    zh: ({ count, size }) => `${count} 项 · ${size}`,
    en: ({ count, size }) =>
      `${count} ${Number(count) === 1 ? "item" : "items"} · ${size}`,
  },
})
