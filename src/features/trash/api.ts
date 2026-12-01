import { queryOptions } from "@tanstack/react-query"
import type { TrashItem, TrashRestoreResponse } from "@shared/api"

import { apiJson } from "@/lib/api"

/** Shared with the files feature, which invalidates it after every delete. */
export const trashQueryKey = ["trash"] as const

export const trashApi = {
  list: (signal?: AbortSignal) =>
    apiJson<TrashItem[]>("/api/trash", { signal }),
  restore: (trashKeys: string[]) =>
    apiJson<TrashRestoreResponse>("/api/trash", {
      method: "POST",
      query: { action: "restore" },
      json: { trashKeys },
    }),
  remove: (trashKeys: string[]) =>
    apiJson<void>("/api/trash", { method: "DELETE", json: { trashKeys } }),
  empty: () =>
    apiJson<void>("/api/trash", { method: "DELETE", json: { all: true } }),
}

export function trashQueryOptions() {
  return queryOptions({
    queryKey: trashQueryKey,
    queryFn: ({ signal }) => trashApi.list(signal),
    staleTime: 15_000,
  })
}
