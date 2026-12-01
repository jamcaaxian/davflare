import type { ListItem } from "@shared/api"

import { fileKind } from "@/lib/file-kind"
import { intlLocale, type Locale } from "@/lib/i18n/core"
import type { SortField, SortOrder } from "@/lib/prefs"
import { extension } from "@/lib/paths"

/** Logical modification time in ms: `mtime` wins over `uploaded`. */
export function modifiedAt(item: ListItem): number {
  const value = item.mtime ?? item.uploaded
  const ms = value ? Date.parse(value) : NaN
  return Number.isNaN(ms) ? 0 : ms
}

/** Folders first, then the chosen field; names compare naturally ("2" < "10"). */
export function sortItems(
  items: readonly ListItem[],
  field: SortField,
  order: SortOrder,
  locale: Locale
): ListItem[] {
  const collator = new Intl.Collator(intlLocale(locale), {
    numeric: true,
    sensitivity: "base",
  })
  const direction = order === "asc" ? 1 : -1
  const byName = (a: ListItem, b: ListItem) => collator.compare(a.name, b.name)

  const compare = (a: ListItem, b: ListItem): number => {
    switch (field) {
      case "size":
        return a.size - b.size || byName(a, b)
      case "modified":
        return modifiedAt(a) - modifiedAt(b) || byName(a, b)
      case "type": {
        const kindA = fileKind(a)
        const kindB = fileKind(b)
        if (kindA !== kindB) return kindA.localeCompare(kindB)
        return (
          extension(a.name).localeCompare(extension(b.name)) || byName(a, b)
        )
      }
      default:
        return byName(a, b)
    }
  }

  return [...items].sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1
    return compare(a, b) * direction
  })
}
