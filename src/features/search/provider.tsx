import type * as React from "react"
import { SearchIcon } from "lucide-react"
import type { ListItem } from "@shared/api"

import { FileIcon, goToFolder, recordRecent } from "@/features/files"
import { filesApi } from "@/lib/api"
import {
  registerCommandGroup,
  registerCommandProvider,
  type CommandResult,
} from "@/lib/commands"
import { translate } from "@/lib/i18n"
import { parentKey } from "@/lib/paths"

import { Highlight } from "./HighlightedText"
import { searchItemToListItem } from "./model"

/** Results shown in ⌘K; "See all" opens the full results page. */
const PALETTE_LIMIT = 8

export function searchHref(query: string, folder = ""): string {
  const path = folder
    ? `/files/${folder.split("/").map(encodeURIComponent).join("/")}`
    : "/files"
  return `${path}?q=${encodeURIComponent(query)}`
}

function iconFor(item: ListItem): React.ComponentType<{ className?: string }> {
  return function ResultIcon() {
    return <FileIcon item={item} variant="inline" className="size-4" />
  }
}

function locationLabel(item: ListItem): string {
  const parent = parentKey(item.key)
  return parent ? `/${parent}` : translate("search.inRoot")
}

/** Folders open; files open in their folder, selected, with the preview on top. */
export function openSearchResult(item: ListItem) {
  recordRecent(item)
  if (item.isDir) goToFolder({ folder: item.key })
  else
    goToFolder({
      folder: parentKey(item.key),
      reveal: item.key,
      preview: item.key,
    })
}

registerCommandGroup({ id: "files", label: "search.groupFiles", order: 5 })

registerCommandProvider({
  id: "search.files",
  group: "files",
  minQuery: 1,
  async search(query, { signal }) {
    const response = await filesApi.search({
      q: query,
      limit: PALETTE_LIMIT,
      signal,
    })
    const results: CommandResult[] = response.items.map((hit) => {
      const item = searchItemToListItem(hit)
      return {
        id: item.key,
        label: item.name,
        labelContent: <Highlight text={item.name} query={query} />,
        description: locationLabel(item),
        icon: iconFor(item),
        run: () => openSearchResult(item),
      }
    })
    if (results.length) {
      results.push({
        id: "search.see-all",
        label: translate("search.seeAll", { query }),
        icon: SearchIcon,
        run: ({ navigate }) => navigate(searchHref(query)),
      })
    }
    return results
  },
})
