import { useQuery } from "@tanstack/react-query"

import { configQueryOptions } from "@/lib/config"

/** `SITES_HOST` from the app config (null while loading or when not configured). */
export function useSitesHost(): string | null {
  const { data } = useQuery(configQueryOptions())
  return data?.sitesHost ?? null
}
