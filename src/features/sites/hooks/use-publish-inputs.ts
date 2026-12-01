import { useQuery } from "@tanstack/react-query"
import type { ListItem } from "@shared/api"

import { listFolder } from "../lib/drive"
import { needsListing, type KindPlan } from "../lib/plan"
import { sourceKey } from "../lib/slug"
import type { PublishKind } from "../lib/kinds"

export interface PublishInputs {
  /** The single folder being published (or listed), when there is one. */
  folder: ListItem | null
  /** The entries the kind picks from: the folder's listing, or the selected files. */
  items: ListItem[]
  loading: boolean
  failed: boolean
  retry: () => void
}

/** A synthetic folder entry (the picker only gives a path). */
export function folderItem(path: string, rootName: string): ListItem {
  const key = sourceKey(path)
  return {
    key,
    name: key ? (key.split("/").pop() ?? key) : rootName,
    size: 0,
    isDir: true,
    uploaded: null,
    updated: null,
    etag: null,
  }
}

/** Resolves the chosen sources into the list of entries a kind can use (listing a folder when needed). */
export function usePublishInputs(
  kind: PublishKind,
  sources: readonly ListItem[]
): PublishInputs {
  const folder = sources.length === 1 && sources[0]!.isDir ? sources[0]! : null
  const listing = useQuery({
    queryKey: ["sites", "listing", folder ? sourceKey(folder.key) : null],
    queryFn: ({ signal }) => listFolder(sourceKey(folder!.key), { signal }),
    enabled: folder !== null && needsListing(kind),
    staleTime: 15_000,
    retry: false,
  })
  const items = folder
    ? (listing.data ?? [])
    : sources.filter((item) => !item.isDir)
  return {
    folder,
    items,
    loading: folder !== null && needsListing(kind) && listing.isPending,
    failed: listing.isError,
    retry: () => void listing.refetch(),
  }
}

/** Name for suggestions: the folder's name, else the folder the chosen files live in. */
export function sourceName(
  inputs: Pick<PublishInputs, "folder">,
  plan: Pick<KindPlan, "files">
): string {
  if (inputs.folder) return inputs.folder.name
  const first = plan.files[0]
  if (!first) return ""
  const parts = first.key.split("/")
  return parts.length > 1 ? (parts[parts.length - 2] ?? "") : ""
}
