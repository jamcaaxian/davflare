import type { ListItem, ManifestSiteKind } from "@shared/api"

import type { PublishKind } from "./kinds"
import {
  limitIssue,
  partitionAlbum,
  partitionBookshelf,
  partitionDir,
  partitionDocs,
  partitionDownloads,
  partitionPodcast,
  totalBytes,
  type LimitIssue,
  type Partition,
} from "./partition"

/** What a publish of `kind` would take from the chosen items. */
export interface KindPlan {
  files: ListItem[]
  /** Chosen entries that this kind leaves out. */
  ignored: number
  bytes: number
  issue: LimitIssue | null
  /** Downloads: the README used as release notes. */
  readme: ListItem | null
  /** Public directory: subfolders that stay private. */
  subdirs: number
}

const MANIFEST_KIND: Partial<Record<PublishKind, ManifestSiteKind>> = {
  album: "album",
  dir: "dir",
  docs: "docs",
  podcast: "podcast",
  downloads: "downloads",
  bookshelf: "bookshelf",
}

export function planFor(
  kind: PublishKind,
  items: readonly ListItem[]
): KindPlan {
  let part: Partition
  let readme: ListItem | null = null
  let subdirs = 0
  switch (kind) {
    case "album":
      part = partitionAlbum(items)
      break
    case "podcast":
      part = partitionPodcast(items)
      break
    case "bookshelf":
      part = partitionBookshelf(items)
      break
    case "docs":
      part = partitionDocs(items)
      break
    case "dir": {
      const dir = partitionDir(items)
      part = dir
      subdirs = dir.subdirs
      break
    }
    case "downloads": {
      const downloads = partitionDownloads(items)
      part = downloads
      readme = downloads.readme
      break
    }
    default:
      part = { files: [], ignored: 0 }
  }
  const bytes = totalBytes(part.files)
  const manifest = MANIFEST_KIND[kind]
  // The docs estimate (rendered pages + images) replaces this once the notes are read.
  const issue = manifest
    ? limitIssue(manifest, part.files.length, kind === "docs" ? 0 : bytes)
    : null
  return {
    files: part.files,
    ignored: part.ignored,
    bytes,
    issue,
    readme,
    subdirs,
  }
}

/** Kinds that can be made from these sources (a folder offers every folder-based kind). */
export function availableKinds(sources: readonly ListItem[]): PublishKind[] {
  if (sources.length === 0)
    return [
      "site",
      "dir",
      "docs",
      "album",
      "podcast",
      "downloads",
      "bookshelf",
      "nav",
    ]
  if (sources.length === 1 && sources[0]!.isDir)
    return ["site", "dir", "docs", "album", "podcast", "downloads", "bookshelf"]
  const files = sources.filter((item) => !item.isDir)
  const out: PublishKind[] = []
  for (const kind of [
    "album",
    "docs",
    "podcast",
    "bookshelf",
    "downloads",
  ] as const) {
    if (planFor(kind, files).files.length > 0) out.push(kind)
  }
  return out
}

export function defaultKindFor(
  sources: readonly ListItem[]
): PublishKind | null {
  if (sources.length === 1 && sources[0]!.isDir) return "site"
  return availableKinds(sources)[0] ?? null
}

/** Kinds that read a list of files, so they need the folder listing. */
export function needsListing(kind: PublishKind): boolean {
  return kind !== "site" && kind !== "nav"
}

/** Kinds that need a folder to start from. */
export function needsSource(kind: PublishKind): boolean {
  return kind !== "nav"
}
