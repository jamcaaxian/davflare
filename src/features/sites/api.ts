import {
  queryOptions,
  useMutation,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query"
import type {
  DeleteSiteResponse,
  SiteCheckResponse,
  SiteConfigRequest,
  SiteConfigResponse,
  SitesListResponse,
  SitesPostBody,
  SiteSummary,
} from "@shared/api"

import { apiJson } from "@/lib/api"

export const sitesQueryKey = ["sites"] as const
export const sitesStatsQueryKey = ["sites", "stats"] as const

/** Thin typed wrappers over `/api/sites` (contract: shared/api/sites.ts). */
export const sitesApi = {
  list: (options: { stats?: boolean; signal?: AbortSignal } = {}) =>
    apiJson<SitesListResponse>("/api/sites", {
      query: { stats: options.stats },
      signal: options.signal,
    }),
  check: (slug: string, signal?: AbortSignal) =>
    apiJson<SiteCheckResponse>("/api/sites", {
      query: { check: slug },
      signal,
    }),
  /** Any POST action; the response type depends on the body. */
  post: <T>(body: SitesPostBody, signal?: AbortSignal) =>
    apiJson<T>("/api/sites", { method: "POST", json: body, signal }),
  config: (body: SiteConfigRequest) =>
    apiJson<SiteConfigResponse>("/api/sites", { method: "POST", json: body }),
  remove: (slug: string, purge: boolean) =>
    apiJson<DeleteSiteResponse>("/api/sites", {
      method: "DELETE",
      query: { slug, purge },
    }),
}

/** The list without object counts: fast, so the page paints first. */
export function sitesQueryOptions() {
  return queryOptions({
    queryKey: sitesQueryKey,
    queryFn: ({ signal }) => sitesApi.list({ signal }),
    staleTime: 15_000,
  })
}

/** Object counts and sizes (the server scans and caches them); merged into the list when ready. */
export function sitesStatsQueryOptions(enabled = true) {
  return queryOptions({
    queryKey: sitesStatsQueryKey,
    queryFn: ({ signal }) => sitesApi.list({ stats: true, signal }),
    staleTime: 60_000,
    enabled,
  })
}

/** Stats from the second query laid over the fast list. */
export function mergeStats(
  sites: readonly SiteSummary[],
  withStats: SitesListResponse | undefined
): SiteSummary[] {
  if (!withStats) return [...sites]
  const stats = new Map(withStats.sites.map((site) => [site.slug, site.stats]))
  return sites.map((site) => ({
    ...site,
    stats: stats.get(site.slug) ?? site.stats,
  }))
}

export function invalidateSites(client: QueryClient) {
  return client.invalidateQueries({ queryKey: sitesQueryKey })
}

let boundClient: QueryClient | null = null
/** SitesHost hands over the app's client so imperative publishes can refresh the page. */
export function bindSitesClient(client: QueryClient) {
  boundClient = client
}
export function refreshSites() {
  if (boundClient) void invalidateSites(boundClient)
}

export function useUpdateSiteConfig() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: SiteConfigRequest) => sitesApi.config(body),
    onSuccess: (updated) => {
      client.setQueryData<SitesListResponse>(sitesQueryKey, (old) =>
        old
          ? {
              ...old,
              sites: old.sites.map((site) =>
                site.slug === updated.slug
                  ? {
                      ...site,
                      spa: updated.spa,
                      passwordProtected: updated.passwordProtected,
                      hostname: updated.hostname,
                    }
                  : site
              ),
            }
          : old
      )
    },
    onSettled: () => void invalidateSites(client),
  })
}

export function useDeleteSite() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ slug, purge }: { slug: string; purge: boolean }) =>
      sitesApi.remove(slug, purge),
    onSettled: () => void invalidateSites(client),
  })
}
