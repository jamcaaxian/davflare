import type { ListItem } from "@shared/api"

import { apiFetch, filesApi } from "@/lib/api"
import { fileUrl } from "@/lib/paths"

import type { DocsPrepareIO } from "./docs"

/** Every entry of one folder (`/api/list` pages). `limit` stops runaway listings. */
export async function listFolder(
  folder: string,
  options: { limit?: number; signal?: AbortSignal } = {}
): Promise<ListItem[]> {
  const max = options.limit ?? 5000
  const items: ListItem[] = []
  let cursor: string | undefined
  do {
    const page = await filesApi.list({
      path: folder,
      limit: 500,
      cursor,
      signal: options.signal,
    })
    items.push(...page.items)
    cursor = page.nextCursor
  } while (cursor && items.length < max)
  return items
}

/** The drive as docs publishing sees it. */
export const driveDocsIO: DocsPrepareIO = {
  readText: async (key) => {
    const response = await apiFetch(fileUrl(key), {
      headers: { Accept: "text/plain, */*" },
    })
    return response.text()
  },
  listDir: (dir) => listFolder(dir),
  search: async (name, prefix) => {
    const result = await filesApi.search({
      q: name,
      prefix,
      match: "name",
      limit: 50,
    })
    return result.items.map((item) => ({
      key: item.key,
      name: item.key.split("/").pop() ?? item.key,
      size: item.size,
      isDir: false,
      uploaded: item.uploaded,
      updated: item.uploaded,
      etag: item.etag ?? null,
      contentType: item.contentType,
    }))
  },
}
