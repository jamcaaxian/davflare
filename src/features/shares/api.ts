import { queryOptions } from "@tanstack/react-query"
import type { CreateShareRequest, ShareSummary } from "@shared/api"

import { apiJson } from "@/lib/api/client"

export const sharesQueryKey = ["shares"] as const

export const sharesApi = {
  list: (signal?: AbortSignal) => apiJson<ShareSummary[]>("/api/shares", { signal }),
  create: (body: CreateShareRequest) => apiJson<ShareSummary>("/api/shares", { method: "POST", json: body }),
  revoke: (token: string) => apiJson<void>("/api/shares", { method: "DELETE", query: { token } }),
}

export function sharesQueryOptions() {
  return queryOptions({
    queryKey: sharesQueryKey,
    queryFn: ({ signal }) => sharesApi.list(signal),
    staleTime: 30_000,
  })
}

export function isShareExpired(share: Pick<ShareSummary, "expiresAt">, now = Date.now()): boolean {
  return share.expiresAt !== null && Date.parse(share.expiresAt) <= now
}
