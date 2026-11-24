import {
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query"
import type { CollectView, CreateCollectRequest } from "@shared/api"

import { apiJson } from "@/lib/api"

export const requestsQueryKey = ["requests"] as const

export const requestsApi = {
  list: (signal?: AbortSignal) =>
    apiJson<CollectView[]>("/api/collects", { signal }),
  create: (body: CreateCollectRequest) =>
    apiJson<CollectView>("/api/collects", { method: "POST", json: body }),
  disable: (token: string) =>
    apiJson<CollectView>("/api/collects", {
      method: "PATCH",
      query: { token },
      json: { disabled: true },
    }),
  remove: (token: string) =>
    apiJson<void>("/api/collects", { method: "DELETE", query: { token } }),
}

export function requestsQueryOptions() {
  return queryOptions({
    queryKey: requestsQueryKey,
    queryFn: ({ signal }) => requestsApi.list(signal),
    // Uploads land while the page is open, so the usage bars refresh on their own.
    staleTime: 10_000,
    refetchInterval: 30_000,
  })
}

export function useCreateRequest() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: CreateCollectRequest) => requestsApi.create(body),
    onSuccess: (created) => {
      client.setQueryData<CollectView[]>(requestsQueryKey, (old) => [
        created,
        ...(old ?? []).filter((r) => r.token !== created.token),
      ])
    },
  })
}

export function useDisableRequest() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (token: string) => requestsApi.disable(token),
    onSuccess: (updated) => {
      client.setQueryData<CollectView[]>(requestsQueryKey, (old) =>
        old?.map((r) => (r.token === updated.token ? updated : r))
      )
    },
  })
}

export function useDeleteRequest() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (token: string) => requestsApi.remove(token),
    onSuccess: (_void, token) => {
      client.setQueryData<CollectView[]>(requestsQueryKey, (old) =>
        old?.filter((r) => r.token !== token)
      )
    },
  })
}
