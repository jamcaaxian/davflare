import { queryOptions, useQuery } from "@tanstack/react-query"
import { DEFAULT_FEATURE_FLAGS, type FeatureFlags } from "@shared/api"

import { configApi } from "@/lib/api"

export const configQueryKey = ["config"] as const

export function configQueryOptions() {
  return queryOptions({
    queryKey: configQueryKey,
    queryFn: () => configApi.get(),
    staleTime: 60_000,
  })
}

/** Owner feature switches; all on until the config has loaded (never hides UI on a flicker). */
export function useFeatureFlags(): FeatureFlags {
  const { data } = useQuery(configQueryOptions())
  return data ?? DEFAULT_FEATURE_FLAGS
}

export const usageQueryKey = ["usage"] as const

export function usageQueryOptions() {
  return queryOptions({
    queryKey: usageQueryKey,
    queryFn: () => configApi.usage(),
    staleTime: 10 * 60_000,
    retry: false,
  })
}
