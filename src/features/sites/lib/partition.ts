import type { ListItem, ManifestSiteKind } from "@shared/api"
import {
  SITE_LIMITS,
  isAlbumCandidate,
  isBookName,
  isDownloadsAssetName,
  isMarkdownName,
  isMediaName,
  isReadmeName,
} from "@shared/sites/rules"

/** What a publish can use out of the chosen items, and how many items it had to leave out. */
export interface Partition {
  files: ListItem[]
  ignored: number
}

function pick(
  items: readonly ListItem[],
  test: (item: ListItem) => boolean
): Partition {
  const files = items.filter((item) => !item.isDir && test(item))
  return { files, ignored: items.length - files.length }
}

export const partitionAlbum = (items: readonly ListItem[]) =>
  pick(items, (i) => isAlbumCandidate(i.name))
export const partitionPodcast = (items: readonly ListItem[]) =>
  pick(items, (i) => isMediaName(i.name))
export const partitionBookshelf = (items: readonly ListItem[]) =>
  pick(items, (i) => isBookName(i.name))
export const partitionDocs = (items: readonly ListItem[]) =>
  pick(items, (i) => isMarkdownName(i.name))

/** A public directory takes the files of one level; subfolders are counted, not published. */
export function partitionDir(
  items: readonly ListItem[]
): Partition & { subdirs: number } {
  const files = items.filter((item) => !item.isDir)
  return { files, ignored: 0, subdirs: items.length - files.length }
}

/** Download pages list every visible file; a README becomes the release notes. */
export function partitionDownloads(
  items: readonly ListItem[]
): Partition & { readme: ListItem | null } {
  let readme: ListItem | null = null
  const files: ListItem[] = []
  let ignored = 0
  for (const item of items) {
    if (item.isDir) ignored += 1
    else if (isReadmeName(item.name)) {
      if (!readme) readme = item
      else ignored += 1
    } else if (isDownloadsAssetName(item.name)) files.push(item)
    else ignored += 1
  }
  return { files, ignored, readme }
}

export function totalBytes(items: readonly Pick<ListItem, "size">[]): number {
  return items.reduce(
    (sum, item) => sum + (Number.isFinite(item.size) ? item.size : 0),
    0
  )
}

export type LimitIssue =
  | { type: "empty" }
  | { type: "count"; count: number; max: number }
  | { type: "size"; bytes: number; max: number }

/** Client-side pre-flight with the server's limits (the server checks again). */
export function limitIssue(
  kind: ManifestSiteKind,
  count: number,
  bytes: number
): LimitIssue | null {
  const limits = SITE_LIMITS[kind]
  if (count <= 0) return { type: "empty" }
  if (count > limits.files) return { type: "count", count, max: limits.files }
  if (bytes > limits.bytes) return { type: "size", bytes, max: limits.bytes }
  return null
}
