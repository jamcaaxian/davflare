import { defineMessages } from "@/lib/i18n/core"

const plural =
  (one: string, many: string) => (vars: Record<string, string | number>) =>
    (Number(vars.count) === 1 ? one : many).replace(
      "{count}",
      String(vars.count)
    )

export const transfersMessages = defineMessages({
  upload: { zh: "上传", en: "Upload" },
  uploadFiles: { zh: "上传文件", en: "Upload files" },
  uploadFolder: { zh: "上传文件夹", en: "Upload folder" },
  transfers: { zh: "传输", en: "Transfers" },
  download: { zh: "下载", en: "Download" },
  downloadZip: { zh: "下载为 ZIP", en: "Download as ZIP" },

  // Summary
  summaryUploading: {
    zh: "正在上传 {count} 项",
    en: plural("Uploading {count} item", "Uploading {count} items"),
  },
  summaryDownloading: {
    zh: "正在下载 {count} 项",
    en: plural("Downloading {count} item", "Downloading {count} items"),
  },
  summaryEta: { zh: "约 {time}", en: "About {time} left" },
  summaryPaused: {
    zh: "已暂停 {count} 项",
    en: plural("{count} paused", "{count} paused"),
  },
  summaryFailed: {
    zh: "{count} 项失败",
    en: plural("{count} failed", "{count} failed"),
  },
  summaryDone: { zh: "全部完成", en: "All done" },
  summaryEmpty: { zh: "没有传输任务", en: "No transfers" },
  summaryEmptyHint: {
    zh: "上传与下载会显示在这里。",
    en: "Uploads and downloads show up here.",
  },
  indicatorLabel: { zh: "传输：{status}", en: "Transfers: {status}" },

  // Panel actions
  pauseAll: { zh: "全部暂停", en: "Pause all" },
  resumeAll: { zh: "全部继续", en: "Resume all" },
  retryFailed: { zh: "重试失败项", en: "Retry failed" },
  cancelAll: { zh: "全部取消", en: "Cancel all" },
  clearFinished: { zh: "清除已完成", en: "Clear completed" },
  collapse: { zh: "收起列表", en: "Collapse" },
  expand: { zh: "展开列表", en: "Expand" },
  more: { zh: "更多操作", en: "More actions" },
  close: { zh: "关闭", en: "Close" },

  // Row
  pause: { zh: "暂停", en: "Pause" },
  resume: { zh: "继续", en: "Resume" },
  cancel: { zh: "取消", en: "Cancel" },
  retry: { zh: "重试", en: "Retry" },
  remove: { zh: "从列表移除", en: "Remove from list" },
  openFolder: { zh: "打开所在文件夹", en: "Show in folder" },
  statusQueued: { zh: "等待中", en: "Waiting" },
  statusPaused: { zh: "已暂停", en: "Paused" },
  statusCanceled: { zh: "已取消", en: "Canceled" },
  statusRetrying: {
    zh: "网络不稳，正在重试…",
    en: "Connection unstable, retrying…",
  },
  uploadedTo: { zh: "已上传到 {folder}", en: "Uploaded to {folder}" },
  downloaded: { zh: "已下载", en: "Downloaded" },
  handedToBrowser: { zh: "已交给浏览器下载", en: "Handed to your browser" },
  rootFolder: { zh: "全部文件", en: "All files" },
  speed: { zh: "{speed}/秒", en: "{speed}/s" },
  remaining: { zh: "剩余 {time}", en: "{time} left" },
  progress: { zh: "{done} / {total}", en: "{done} of {total}" },

  // Toasts and announcements
  toastUploaded: {
    zh: "已上传 {count} 项",
    en: plural("Uploaded {count} item", "Uploaded {count} items"),
  },
  toastPartlyFailed: {
    zh: "已上传 {done} 项，{failed} 项失败",
    en: "{done} uploaded, {failed} failed",
  },
  toastAllFailed: {
    zh: "{count} 项上传失败",
    en: plural("{count} upload failed", "{count} uploads failed"),
  },
  toastSkipped: {
    zh: "已跳过 {count} 项",
    en: plural("Skipped {count} item", "Skipped {count} items"),
  },
  toastRejected: {
    zh: "有 {count} 项的路径无法上传",
    en: plural(
      "{count} item has an unusable path",
      "{count} items have unusable paths"
    ),
  },
  toastSessionExpired: {
    zh: "登录已过期，上传已暂停。重新登录后可继续。",
    en: "Your session expired; uploads are paused. Sign in to continue.",
  },
  toastDownloadFailed: {
    zh: "“{name}”下载失败",
    en: "Couldn’t download “{name}”",
  },
  view: { zh: "查看", en: "View" },
  show: { zh: "显示", en: "Show" },
  liveUploaded: {
    zh: "已上传 {count} 项到 {folder}",
    en: "Uploaded {count} to {folder}",
  },
  liveFailed: {
    zh: "“{name}”上传失败：{reason}",
    en: "“{name}” failed: {reason}",
  },

  // Conflicts
  conflictFileTitle: { zh: "“{name}”已存在", en: "“{name}” already exists" },
  conflictFolderTitle: {
    zh: "文件夹“{name}”已存在",
    en: "A folder named “{name}” already exists",
  },
  conflictDescription: {
    zh: "{folder} 中已有同名项目。要替换它、保留两者，还是跳过？",
    en: "There is already an item with this name in {folder}. Replace it, keep both, or skip?",
  },
  conflictFolderDescription: {
    zh: "{folder} 中已有同名文件夹。合并会替换其中同名的文件。",
    en: "{folder} already has a folder with this name. Merging replaces files with the same names.",
  },
  conflictKindDescription: {
    zh: "{folder} 中已有同名的{kind}，无法直接替换，可以保留两者或跳过。",
    en: "{folder} already has a {kind} with this name, so it can’t be replaced. Keep both or skip.",
  },
  conflictKindFile: { zh: "文件", en: "file" },
  conflictKindFolder: { zh: "文件夹", en: "folder" },
  replace: { zh: "替换", en: "Replace" },
  merge: { zh: "合并", en: "Merge" },
  keepBoth: { zh: "保留两者", en: "Keep both" },
  skip: { zh: "跳过", en: "Skip" },
  applyToAll: {
    zh: "对其余 {count} 个冲突执行相同操作",
    en: plural(
      "Do this for the other conflict",
      "Do this for the other {count} conflicts"
    ),
  },

  // Errors
  errorNetwork: { zh: "网络连接中断", en: "Network connection lost" },
  errorTooLarge: {
    zh: "文件超出单次请求上限",
    en: "File is larger than one request allows",
  },
  errorForbidden: { zh: "没有写入权限", en: "No permission to write here" },
  errorConflict: {
    zh: "目标位置有同名文件夹",
    en: "A folder with this name is in the way",
  },
  errorServer: {
    zh: "服务器暂时不可用",
    en: "The server is temporarily unavailable",
  },
  errorUnknown: { zh: "上传失败", en: "Upload failed" },

  // Commands
  cmdShowTransfers: { zh: "显示传输面板", en: "Show transfers" },
})
