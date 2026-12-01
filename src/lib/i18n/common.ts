import { defineMessages } from "./core"

/** Words used across features. Feature-specific copy belongs in that feature's i18n.ts. */
export const commonMessages = defineMessages({
  ok: { zh: "好", en: "OK" },
  cancel: { zh: "取消", en: "Cancel" },
  close: { zh: "关闭", en: "Close" },
  save: { zh: "保存", en: "Save" },
  done: { zh: "完成", en: "Done" },
  delete: { zh: "删除", en: "Delete" },
  rename: { zh: "重命名", en: "Rename" },
  open: { zh: "打开", en: "Open" },
  retry: { zh: "重试", en: "Try again" },
  refresh: { zh: "刷新", en: "Refresh" },
  back: { zh: "返回", en: "Back" },
  more: { zh: "更多", en: "More" },
  copy: { zh: "复制", en: "Copy" },
  copied: { zh: "已复制", en: "Copied" },
  loading: { zh: "正在加载…", en: "Loading…" },
  search: { zh: "搜索", en: "Search" },
  name: { zh: "名称", en: "Name" },
  size: { zh: "大小", en: "Size" },
  modified: { zh: "修改时间", en: "Modified" },
  kind: { zh: "类型", en: "Kind" },
  comingSoon: { zh: "即将推出", en: "Coming soon" },
  comingSoonHint: {
    zh: "这部分功能正在搬到全新的界面，很快就好。",
    en: "This part is moving to the new interface. It's nearly there.",
  },
  unknownError: {
    zh: "出了点问题，请稍后再试。",
    en: "Something went wrong. Please try again.",
  },
  networkError: {
    zh: "网络连接中断，请检查网络后重试。",
    en: "You appear to be offline. Check your connection and try again.",
  },
  items: {
    zh: ({ count }) => `${count} 项`,
    en: ({ count }) => `${count} ${Number(count) === 1 ? "item" : "items"}`,
  },
})
