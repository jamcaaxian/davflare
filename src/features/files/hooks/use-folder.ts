import * as React from "react"
import { infiniteQueryOptions, useInfiniteQuery } from "@tanstack/react-query"
import type { ListItem } from "@shared/api"

import { filesApi } from "@/lib/api"

/** Page size for `/api/list`. The server sorts within a page only, so we pull every page. */
const PAGE_SIZE = 500

export const folderQueryKey = (folder: string) => ["folder", folder] as const

export function folderQueryOptions(folder: string) {
  return infiniteQueryOptions({
    queryKey: folderQueryKey(folder),
    queryFn: ({ pageParam, signal }) =>
      filesApi.list({
        path: folder,
        limit: PAGE_SIZE,
        cursor: pageParam,
        media: true,
        signal,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 30_000,
  })
}

/** Merge pages; a delimited prefix can show up next to its own directory marker. */
export function mergeListPages(
  pages: readonly { items: readonly ListItem[] }[]
): ListItem[] {
  const byKey = new Map<string, ListItem>()
  for (const page of pages) {
    for (const item of page.items) {
      const existing = byKey.get(item.key)
      byKey.set(
        item.key,
        existing
          ? { ...existing, ...item, isDir: existing.isDir || item.isDir }
          : item
      )
    }
  }
  return Array.from(byKey.values())
}

/**
 * A folder's complete listing. Remaining pages load in the background right after the first one
 * renders, so large folders appear instantly and sort globally once complete.
 */
export function useFolder(folder: string) {
  const query = useInfiniteQuery(folderQueryOptions(folder))
  const { hasNextPage, isFetchingNextPage, isError, fetchNextPage } = query

  React.useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && !isError) void fetchNextPage()
  }, [hasNextPage, isFetchingNextPage, isError, fetchNextPage])

  const items = React.useMemo(
    () => mergeListPages(query.data?.pages ?? []),
    [query.data]
  )

  return {
    items,
    isPending: query.isPending,
    isError: query.isError,
    error: query.error,
    isComplete: !hasNextPage,
    isRefetching: query.isRefetching,
    refetch: query.refetch,
  }
}
