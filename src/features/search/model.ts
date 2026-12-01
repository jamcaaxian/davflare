import type { ListItem, SearchItem } from "@shared/api"
import { DIRECTORY_CONTENT_TYPE } from "@shared/constants"

import { fileKind, type FileKind } from "@/lib/file-kind"
import type { MessageKey } from "@/lib/i18n"
import { basename } from "@/lib/paths"

/** Search hits are raw objects; directory markers come back as folders. */
export function searchItemToListItem(item: SearchItem): ListItem {
  return {
    key: item.key,
    name: basename(item.key),
    size: item.size,
    isDir: item.contentType === DIRECTORY_CONTENT_TYPE,
    uploaded: item.uploaded,
    updated: item.uploaded,
    etag: item.etag ?? null,
    contentType: item.contentType || undefined,
    thumbnail: item.thumbnail || undefined,
  }
}

export type SearchFilter =
  | "all"
  | "folders"
  | "images"
  | "videos"
  | "audio"
  | "documents"
  | "archives"
  | "code"
  | "other"

export const SEARCH_FILTERS: readonly {
  id: SearchFilter
  label: MessageKey
}[] = [
  { id: "all", label: "search.filterAll" },
  { id: "folders", label: "search.filterFolders" },
  { id: "images", label: "search.filterImages" },
  { id: "videos", label: "search.filterVideos" },
  { id: "audio", label: "search.filterAudio" },
  { id: "documents", label: "search.filterDocuments" },
  { id: "archives", label: "search.filterArchives" },
  { id: "code", label: "search.filterCode" },
  { id: "other", label: "search.filterOther" },
]

const BY_KIND: Record<FileKind, Exclude<SearchFilter, "all">> = {
  folder: "folders",
  image: "images",
  video: "videos",
  audio: "audio",
  pdf: "documents",
  doc: "documents",
  sheet: "documents",
  slides: "documents",
  text: "documents",
  archive: "archives",
  code: "code",
  font: "other",
  other: "other",
}

export function filterOf(
  item: Pick<ListItem, "name" | "isDir" | "contentType">
): Exclude<SearchFilter, "all"> {
  return BY_KIND[fileKind(item)]
}

/** How many loaded results fall in each filter ("all" included). */
export function countByFilter(
  items: readonly ListItem[]
): Record<SearchFilter, number> {
  const counts = Object.fromEntries(
    SEARCH_FILTERS.map((filter) => [filter.id, 0])
  ) as Record<SearchFilter, number>
  counts.all = items.length
  for (const item of items) counts[filterOf(item)] += 1
  return counts
}

export function applyFilter(
  items: readonly ListItem[],
  filter: SearchFilter
): ListItem[] {
  return filter === "all"
    ? [...items]
    : items.filter((item) => filterOf(item) === filter)
}
