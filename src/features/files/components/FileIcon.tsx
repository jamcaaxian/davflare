import type * as React from "react"
import {
  FileArchiveIcon,
  FileAudioIcon,
  FileCode2Icon,
  FileIcon as GenericFileIcon,
  FileImageIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  FileTypeIcon,
  FileVideoIcon,
  PresentationIcon,
  TypeIcon,
} from "lucide-react"

import { fileKind, type FileKind } from "@/lib/file-kind"
import type { MessageKey } from "@/lib/i18n"
import { cn } from "@/lib/utils"

const ICONS: Record<
  Exclude<FileKind, "folder">,
  React.ComponentType<{ className?: string; strokeWidth?: number }>
> = {
  image: FileImageIcon,
  video: FileVideoIcon,
  audio: FileAudioIcon,
  pdf: FileTypeIcon,
  doc: FileTextIcon,
  sheet: FileSpreadsheetIcon,
  slides: PresentationIcon,
  archive: FileArchiveIcon,
  code: FileCode2Icon,
  text: FileTextIcon,
  font: TypeIcon,
  other: GenericFileIcon,
}

/** Tailwind classes per kind (static strings so the compiler can see them). */
const TONES: Record<FileKind, { text: string; tile: string }> = {
  folder: { text: "text-kind-folder", tile: "bg-kind-folder/10" },
  image: { text: "text-kind-image", tile: "bg-kind-image/10" },
  video: { text: "text-kind-video", tile: "bg-kind-video/10" },
  audio: { text: "text-kind-audio", tile: "bg-kind-audio/10" },
  pdf: { text: "text-kind-pdf", tile: "bg-kind-pdf/10" },
  doc: { text: "text-kind-doc", tile: "bg-kind-doc/10" },
  sheet: { text: "text-kind-sheet", tile: "bg-kind-sheet/10" },
  slides: { text: "text-kind-slides", tile: "bg-kind-slides/10" },
  archive: { text: "text-kind-archive", tile: "bg-kind-archive/10" },
  code: { text: "text-kind-code", tile: "bg-kind-code/10" },
  text: { text: "text-kind-text", tile: "bg-kind-text/10" },
  font: { text: "text-kind-font", tile: "bg-kind-font/10" },
  other: { text: "text-kind-other", tile: "bg-kind-other/10" },
}

export const KIND_LABELS: Record<FileKind, MessageKey> = {
  folder: "files.kindFolder",
  image: "files.kindImage",
  video: "files.kindVideo",
  audio: "files.kindAudio",
  pdf: "files.kindPdf",
  doc: "files.kindDoc",
  sheet: "files.kindSheet",
  slides: "files.kindSlides",
  archive: "files.kindArchive",
  code: "files.kindCode",
  text: "files.kindText",
  font: "files.kindFont",
  other: "files.kindOther",
}

/** Two-tone folder: lighter back panel, solid front. */
export function FolderGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 48 40"
      aria-hidden="true"
      className={cn("text-kind-folder", className)}
    >
      <path
        d="M4 8.5A4.5 4.5 0 0 1 8.5 4h9.3c1.2 0 2.3.5 3.2 1.3l2.4 2.4c.8.8 2 1.3 3.2 1.3h12.9A4.5 4.5 0 0 1 44 13.5V32a4.5 4.5 0 0 1-4.5 4.5h-31A4.5 4.5 0 0 1 4 32V8.5Z"
        fill="currentColor"
        opacity="0.55"
      />
      <path
        d="M4 15.5A4.5 4.5 0 0 1 8.5 11h31a4.5 4.5 0 0 1 4.5 4.5V32a4.5 4.5 0 0 1-4.5 4.5h-31A4.5 4.5 0 0 1 4 32V15.5Z"
        fill="currentColor"
      />
      <path
        d="M8.5 11h31a4.5 4.5 0 0 1 4.4 3.6H4.1A4.5 4.5 0 0 1 8.5 11Z"
        fill="white"
        opacity="0.18"
      />
    </svg>
  )
}

/**
 * - `tile`   fills a square preview box (grid cards); icon centred on a soft kind tint
 * - `inline` compact icon for rows and menus
 */
export function FileIcon({
  item,
  variant = "inline",
  className,
}: {
  item: { name: string; isDir?: boolean; contentType?: string | null }
  variant?: "tile" | "inline"
  className?: string
}) {
  const kind = fileKind(item)
  const tone = TONES[kind]

  if (variant === "inline") {
    if (kind === "folder")
      return <FolderGlyph className={cn("size-5 shrink-0", className)} />
    const Icon = ICONS[kind]
    return (
      <Icon
        className={cn("size-[1.125rem] shrink-0", tone.text, className)}
        strokeWidth={1.75}
      />
    )
  }

  if (kind === "folder") {
    return (
      <div
        className={cn("flex size-full items-center justify-center", className)}
      >
        <FolderGlyph className="w-[52%] drop-shadow-[0_6px_10px_oklch(0.45_0.12_248/0.18)]" />
      </div>
    )
  }

  const Icon = ICONS[kind]
  return (
    <div
      className={cn(
        "flex size-full items-center justify-center",
        tone.tile,
        className
      )}
    >
      <Icon className={cn("size-[34%]", tone.text)} strokeWidth={1.4} />
    </div>
  )
}
