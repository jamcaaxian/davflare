import * as React from "react"
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query"
import type {
  CreateShareRequest,
  ListItem,
  ShareSummary,
  StatResponse,
} from "@shared/api"

import { apiJson, filesApi } from "@/lib/api"

export const sharesQueryKey = ["shares"] as const

export const sharesApi = {
  list: (signal?: AbortSignal) =>
    apiJson<ShareSummary[]>("/api/shares", { signal }),
  create: (body: CreateShareRequest) =>
    apiJson<ShareSummary>("/api/shares", { method: "POST", json: body }),
  revoke: (token: string) =>
    apiJson<void>("/api/shares", { method: "DELETE", query: { token } }),
}

export function sharesQueryOptions() {
  return queryOptions({
    queryKey: sharesQueryKey,
    queryFn: ({ signal }) => sharesApi.list(signal),
    staleTime: 30_000,
  })
}

let boundClient: QueryClient | null = null
/** SharesHost hands over the app's query client so imperative actions can refresh the list. */
export function bindSharesClient(client: QueryClient) {
  boundClient = client
}
export function invalidateShares() {
  void boundClient?.invalidateQueries({ queryKey: sharesQueryKey })
}

export function isShareExpired(
  share: Pick<ShareSummary, "expiresAt">,
  now = Date.now()
): boolean {
  return share.expiresAt !== null && Date.parse(share.expiresAt) <= now
}

/** Creates a share and puts it at the top of the cached list. */
export function useCreateShare() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: CreateShareRequest) => sharesApi.create(body),
    onSuccess: (created) => {
      client.setQueryData<ShareSummary[]>(sharesQueryKey, (old) => [
        created,
        ...(old ?? []).filter((s) => s.token !== created.token),
      ])
    },
  })
}

/** Revokes a share; the card disappears immediately and comes back if the request fails. */
export function useRevokeShare() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (token: string) => sharesApi.revoke(token),
    onMutate: async (token) => {
      await client.cancelQueries({ queryKey: sharesQueryKey })
      const previous = client.getQueryData<ShareSummary[]>(sharesQueryKey)
      client.setQueryData<ShareSummary[]>(sharesQueryKey, (old) =>
        old?.filter((s) => s.token !== token)
      )
      return { previous }
    },
    onError: (_error, _token, context) => {
      if (context?.previous)
        client.setQueryData(sharesQueryKey, context.previous)
    },
    onSettled: () =>
      void client.invalidateQueries({ queryKey: sharesQueryKey }),
  })
}

/**
 * A listing entry for a shared key (the thumbnail needs its ETag and type). The list answers with
 * each file's `target`; only a share without one (just created, so not from the list) is looked up
 * with `/api/stat`. Folders, missing files and failures fall back to a plain item.
 */
export function useShareItem(
  share: Pick<ShareSummary, "key" | "name" | "isDir" | "target">
): ListItem {
  const { data } = useQuery({
    queryKey: ["stat", share.key],
    queryFn: ({ signal }): Promise<StatResponse> =>
      filesApi.stat(share.key, signal),
    enabled: !share.isDir && share.target === undefined,
    staleTime: 5 * 60_000,
    retry: false,
  })
  const looked = data?.kind === "file" ? data : null
  const file = share.target === undefined ? looked : share.target
  return React.useMemo(
    () => ({
      key: share.key,
      name: share.name,
      isDir: share.isDir,
      size: file?.size ?? 0,
      uploaded: file?.uploaded ?? null,
      updated: file?.uploaded ?? null,
      etag: file?.etag ?? null,
      contentType: file?.contentType,
      thumbnail: file?.thumbnail,
    }),
    [share.key, share.name, share.isDir, file]
  )
}
