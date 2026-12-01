import { ExternalLinkIcon } from "lucide-react"

import { getApiConfig } from "@/lib/api"
import { registerFileAction } from "@/lib/file-actions"
import { fileUrl } from "@/lib/paths"

import { previewKind } from "./lib/kinds"

/**
 * Media file actions. "Open" (files.open → the lightbox) belongs to the files feature; double-click,
 * Enter and Space in the browser open the lightbox through it. Imported once by
 * src/features/registry.ts.
 */

/** The raw file in its own tab: the browser's own viewer for PDFs, images, video, audio and text. */
registerFileAction({
  id: "media.open-new-tab",
  group: "open",
  label: "media.openInNewTab",
  icon: ExternalLinkIcon,
  order: 20,
  surfaces: ["context"],
  when: ({ items }) =>
    getApiConfig().mode !== "embed" &&
    items.length === 1 &&
    !items[0]!.isDir &&
    previewKind(items[0]!) !== "other",
  run: ({ items }) => {
    window.open(fileUrl(items[0]!.key), "_blank", "noopener,noreferrer")
  },
})
