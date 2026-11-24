import { defineMessages } from "@/lib/i18n/core"

export const pasteMessages = defineMessages({
  title: { zh: "文本快传", en: "Quick paste" },
  description: {
    zh: "粘贴一段文字，立刻生成一个可分享的链接。",
    en: "Paste some text and get a shareable link right away.",
  },
  dialogDescription: {
    zh: "文字会存为「{folder}」里的一个新 .txt 文件，并生成分享链接。",
    en: "Your text is saved as a new .txt file in “{folder}” and shared as a link.",
  },
  textPlaceholder: {
    zh: "在这里粘贴或输入要分享的文字…",
    en: "Paste or type the text you want to share…",
  },
  textLabel: { zh: "要分享的文字", en: "Text to share" },
  fileName: { zh: "文件名", en: "File name" },
  defaultName: { zh: "文字", en: "text" },
  nameEmpty: { zh: "请输入文件名", en: "Enter a file name" },
  nameSlash: { zh: "文件名不能包含 /", en: "A file name can't contain /" },
  nameDots: { zh: "这不是有效的文件名", en: "That isn't a valid file name" },
  nameLong: { zh: "文件名太长了", en: "That file name is too long" },
  size: { zh: "{used} / {max}", en: "{used} of {max}" },
  tooLarge: {
    zh: "文字超过了 {max}，请删减后再试。",
    en: "That's over {max}. Shorten the text and try again.",
  },
  empty: { zh: "先输入一些文字", en: "Enter some text first" },
  expiry: { zh: "有效期", en: "Expires" },
  expiry1d: { zh: "1 天", en: "1 day" },
  expiry7d: { zh: "7 天", en: "7 days" },
  expiry30d: { zh: "30 天", en: "30 days" },
  expiryNever: { zh: "永久", en: "Never" },
  code: { zh: "提取码（可选）", en: "Extract code (optional)" },
  codePlaceholder: { zh: "留空则不需要", en: "Leave empty for none" },
  codeGenerate: { zh: "随机生成", en: "Generate" },
  codeShort: { zh: "提取码需 4–32 位", en: "Use 4–32 characters" },
  create: { zh: "创建链接", en: "Create link" },
  creating: { zh: "正在创建…", en: "Creating…" },
  readyTitle: { zh: "链接已就绪", en: "Your link is ready" },
  savedAs: { zh: "已保存为 {name}", en: "Saved as {name}" },
  another: { zh: "再传一段", en: "Paste more" },
  saveOnly: {
    zh: "文字已保存为「{name}」，但链接没能创建。可以重试，或到文件里手动分享。",
    en: "The text is saved as “{name}”, but the link couldn't be created. Try again, or share it from Files.",
  },
  retryLink: { zh: "重新创建链接", en: "Try creating the link again" },
})
