import { defineMessages } from "@/lib/i18n/core"

export const mediaMessages = defineMessages({
  /* —— Photos timeline ——————————————————————————————————————————————————————————— */
  photosTitle: { zh: "照片", en: "Photos" },
  photosDescription: {
    zh: "网盘里的照片和视频，按拍摄时间排成一条时间线。",
    en: "Every photo and video in your drive, on one timeline by date taken.",
  },
  photosCount: {
    zh: ({ count }) => `${count} 张照片和视频`,
    en: ({ count }) =>
      `${count} ${Number(String(count).replace(/\D/g, "")) === 1 ? "photo or video" : "photos and videos"}`,
  },
  photosScanning: {
    zh: ({ count }) => `正在整理时间线… 已找到 ${count} 项`,
    en: ({ count }) => `Building your timeline… ${count} found so far`,
  },
  emptyTitle: { zh: "还没有照片", en: "No photos yet" },
  emptyDescription: {
    zh: "上传的照片和视频会出现在这里，按拍摄日期自动整理。",
    en: "Photos and videos you upload show up here, sorted by the day they were taken.",
  },
  uploadPhotos: { zh: "上传照片", en: "Upload photos" },
  errorTitle: { zh: "无法载入照片", en: "Couldn't load your photos" },
  errorDescription: {
    zh: "时间线暂时无法读取，请稍后重试。",
    en: "The timeline couldn't be read right now. Please try again.",
  },
  selectDay: { zh: "选择这一天", en: "Select this day" },
  deselectDay: { zh: "取消选择这一天", en: "Deselect this day" },
  selectPhoto: { zh: "选择", en: "Select" },
  dayCount: {
    zh: ({ count }) => `${count} 项`,
    en: ({ count }) => `${count} ${Number(count) === 1 ? "item" : "items"}`,
  },
  scrubber: { zh: "按月份跳转", en: "Jump to a month" },
  today: { zh: "今天", en: "Today" },
  yesterday: { zh: "昨天", en: "Yesterday" },

  /* —— Lightbox ———————————————————————————————————————————————————————————————— */
  viewer: { zh: "预览", en: "Preview" },
  position: { zh: "第 {index} 项，共 {total} 项", en: "{index} of {total}" },
  previous: { zh: "上一项", en: "Previous" },
  next: { zh: "下一项", en: "Next" },
  info: { zh: "信息", en: "Info" },
  share: { zh: "分享", en: "Share" },
  download: { zh: "下载", en: "Download" },
  delete: { zh: "删除", en: "Delete" },
  loadingOriginal: { zh: "正在载入原图", en: "Loading full resolution" },
  loadFailed: { zh: "无法载入这张照片", en: "Couldn't load this photo" },
  loadFileFailed: { zh: "无法载入这个文件", en: "Couldn't load this file" },
  loadFailedHint: {
    zh: "它可能已被移动或删除，也可能是网络问题。",
    en: "It may have moved, or the connection dropped.",
  },
  noPreviewHint: {
    zh: "下载后用合适的应用打开。",
    en: "Download it to open it in another app.",
  },
  rawHint: {
    zh: "浏览器无法直接显示相机 RAW 格式，下载后用照片应用打开。",
    en: "Browsers can't show camera RAW files. Download it to open it in a photo app.",
  },
  tooLarge: { zh: "文件太大，无法在这里预览", en: "Too large to preview here" },
  tooLargeHint: {
    zh: "超过 {size} 的文本文件请下载后查看。",
    en: "Text files over {size} open after downloading.",
  },
  openInNewTab: { zh: "在新标签页中打开", en: "Open in New Tab" },
  heicConverting: { zh: "正在转换 HEIC 照片", en: "Converting HEIC photo" },

  /* text & markdown */
  edit: { zh: "编辑", en: "Edit" },
  saved: { zh: "已保存", en: "Saved" },
  saveFailed: { zh: "保存失败：{message}", en: "Couldn't save: {message}" },
  unsaved: { zh: "未保存", en: "Unsaved" },
  preview: { zh: "预览", en: "Preview" },
  previewFailed: { zh: "无法打开预览", en: "Couldn't open the preview" },
  source: { zh: "源码", en: "Source" },
  lines: {
    zh: ({ count }) => `${count} 行`,
    en: ({ count }) => `${count} ${Number(count) === 1 ? "line" : "lines"}`,
  },
  textEditor: { zh: "{name} 的内容", en: "Contents of {name}" },
  conflictTitle: {
    zh: "文件已在别处被修改",
    en: "This file changed somewhere else",
  },
  conflictDescription: {
    zh: "打开之后，另一个设备或应用保存了新版本。覆盖会丢掉那边的修改；重新载入会丢掉你在这里的修改。",
    en: "Another device or app saved a newer version after you opened it. Overwriting loses those changes; reloading loses yours.",
  },
  overwrite: { zh: "覆盖", en: "Overwrite" },
  reload: { zh: "重新载入", en: "Reload" },
  discardTitle: { zh: "放弃未保存的修改？", en: "Discard unsaved changes?" },
  discardDescription: {
    zh: "对“{name}”的修改还没有保存。",
    en: "Your changes to “{name}” haven't been saved.",
  },
  discard: { zh: "放弃修改", en: "Discard" },
  keepEditing: { zh: "继续编辑", en: "Keep editing" },

  /* audio */
  play: { zh: "播放", en: "Play" },
  pause: { zh: "暂停", en: "Pause" },
  back15: { zh: "后退 15 秒", en: "Back 15 seconds" },
  forward15: { zh: "前进 15 秒", en: "Forward 15 seconds" },
  speed: { zh: "播放速度", en: "Playback speed" },
  mute: { zh: "静音", en: "Mute" },
  unmute: { zh: "取消静音", en: "Unmute" },
  seek: { zh: "播放进度", en: "Playback position" },

  /* info panel */
  infoTitle: { zh: "详细信息", en: "Details" },
  closeInfo: { zh: "关闭信息", en: "Close info" },
  taken: { zh: "拍摄于", en: "Taken" },
  modifiedAt: { zh: "修改于", en: "Modified" },
  camera: { zh: "相机", en: "Camera" },
  aperture: { zh: "光圈", en: "Aperture" },
  shutter: { zh: "快门", en: "Shutter" },
  focalLength: { zh: "焦距", en: "Focal length" },
  dimensions: { zh: "尺寸", en: "Dimensions" },
  duration: { zh: "时长", en: "Duration" },
  location: { zh: "位置", en: "Location" },
  showInFolder: { zh: "在文件夹中显示", en: "Show in folder" },
  copyCoordinates: { zh: "复制坐标", en: "Copy coordinates" },
  coordinatesCopied: { zh: "坐标已复制", en: "Coordinates copied" },
  noCamera: {
    zh: "这张照片没有记录相机信息",
    en: "No camera details were recorded",
  },
  uploadedAt: { zh: "上传于", en: "Uploaded" },
})
