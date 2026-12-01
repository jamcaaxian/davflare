import { QueryClient } from "@tanstack/react-query"

import { isApiError } from "@/lib/api"

/** Client errors are final; network and 5xx errors retry twice with backoff. */
function shouldRetry(failureCount: number, error: unknown): boolean {
  if (isApiError(error) && !error.isNetwork && error.status < 500) return false
  return failureCount < 2
}

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: shouldRetry,
        refetchOnWindowFocus: true,
        staleTime: 15_000,
      },
      mutations: {
        retry: false,
      },
    },
  })
}

/** The app's client (imperative code such as palette commands may need it). */
export const queryClient = createQueryClient()
