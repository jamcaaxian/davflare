import { ArchiveRestoreIcon, GlobeIcon, PlusIcon } from "lucide-react"

import { registerCommand } from "@/lib/commands"
import { registerFileAction } from "@/lib/file-actions"

import { openPublishDialog, openZipDeployDialog } from "./index"
import { sitesEnabled } from "./lib/enabled"
import { availableKinds, defaultKindFor } from "./lib/plan"

/**
 * Publish: one entry on folders and selections. The dialog offers every kind the selection can
 * become (site, directory, docs, album, podcast, downloads, bookshelf), so the menus stay short.
 * Availability follows the legacy rules: a folder offers every folder-based kind; files offer the
 * kinds they can feed (Markdown → docs, photos → album, audio/video → podcast, PDF/EPUB → bookshelf).
 */
registerFileAction({
  id: "sites.publish",
  group: "publish",
  label: "sites.publishAction",
  icon: GlobeIcon,
  order: 10,
  surfaces: ["context", "selection"],
  when: ({ items }) =>
    sitesEnabled() && items.length > 0 && availableKinds(items).length > 0,
  run: ({ items, folder }) => {
    const kind = defaultKindFor(items)
    if (kind) openPublishDialog({ kind, sources: items, folder })
  },
})

registerCommand({
  id: "sites.new",
  group: "actions",
  label: "sites.cmdNewSite",
  icon: PlusIcon,
  keywords: [
    "publish",
    "site",
    "website",
    "album",
    "docs",
    "发布",
    "站点",
    "网站",
    "相册",
    "文档",
  ],
  when: sitesEnabled,
  run: ({ close }) => {
    close()
    openPublishDialog({ kind: "site", sources: [], folder: "" })
  },
})

registerCommand({
  id: "sites.deploy-zip",
  group: "actions",
  label: "sites.cmdDeployZip",
  icon: ArchiveRestoreIcon,
  keywords: ["zip", "deploy", "upload", "站点", "部署", "压缩包"],
  when: sitesEnabled,
  run: ({ close }) => {
    close()
    openZipDeployDialog()
  },
})
