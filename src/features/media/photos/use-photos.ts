import * as React from "react"
import {
  infiniteQueryOptions,
  useInfiniteQuery,
  useQueryClient,
} from "@tanstack/react-query"
import type { ListItem } from "@shared/api"
import { PHOTOS_PAGE_MAX } from "@shared/api/photos"
import { unquoteEtag } from "@shared/api/thumbs"

import { mediaApi } from "../lib/api"
import { mediaKind } from "../lib/kinds"
import { knownMedia, useAspectVersion } from "../lib/thumb-store"
import { photoToListItem } from "./timeline-layout"

export const photosQueryKey = (prefix: string) => ["photos", prefix] as const

export function photosQueryOptions(prefix = "") {
  return infiniteQueryOptions({
    queryKey: photosQueryKey(prefix),
    queryFn: ({ pageParam, signal }) =>
      mediaApi.photos({
        prefix: prefix || undefined,
        cursor: pageParam,
        limit: PHOTOS_PAGE_MAX,
        signal,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 60_000,
    // Every page is refetched on a refresh; do not do that just because the tab regained focus.
    refetchOnWindowFocus: false,
  })
}

/**
 * Every photo and video in the drive. `/api/photos` walks the bucket in key order, a page per
 * thousand objects scanned; the remaining pages load right after the first one renders, so the
 * timeline appears at once and fills in (newest first) as the scan proceeds.
 *
 * Writes anywhere (uploads, moves, trash) invalidate folder listings; the timeline follows them.
 */
export function usePhotos(prefix = "") {
  const queryClient = useQueryClient()
  const query = useInfiniteQuery(photosQueryOptions(prefix))
  const { hasNextPage, isFetchingNextPage, isError, fetchNextPage } = query

  React.useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && !isError) void fetchNextPage()
  }, [hasNextPage, isFetchingNextPage, isError, fetchNextPage])

  React.useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== "updated" || event.action.type !== "invalidate") return
      if (event.query.queryKey[0] !== "folder") return
      if (timer) clearTimeout(timer)
      timer = setTimeout(
        () =>
          void queryClient.invalidateQueries({
            queryKey: photosQueryKey(prefix),
          }),
        400
      )
    })
    return () => {
      unsubscribe()
      if (timer) clearTimeout(timer)
    }
  }, [queryClient, prefix])

  // Thumbnails generated while the page is open carry the capture date the index will have.
  const learned = useAspectVersion()
  const items = React.useMemo<ListItem[]>(() => {
    const seen = new Set<string>()
    const out: ListItem[] = []
    for (const page of query.data?.pages ?? []) {
      for (const photo of page.items) {
        if (seen.has(photo.key)) continue
        seen.add(photo.key)
        const item = photoToListItem(photo)
        // The server matches by content type too; `.ts` sources typed video/mp2t are not videos.
        if (!mediaKind(item)) continue
        if (!item.media || item.media.exifStale) {
          const media = knownMedia(unquoteEtag(photo.etag))
          if (media) item.media = media
        }
        out.push(item)
      }
    }
    return out
    // `learned` re-reads media facts learned since the last page arrived.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.data, learned])

  return {
    items,
    isPending: query.isPending,
    isError: query.isError && items.length === 0,
    isComplete: !hasNextPage && !query.isPending,
    refetch: query.refetch,
  }
}
