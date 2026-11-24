import { queryOptions } from "@tanstack/react-query"
import type {
  PasskeyRegistrationOptions,
  PasskeyRegistrationVerifyRequest,
  PasskeysResponse,
  PasskeySummary,
  SetupResponse,
} from "@shared/api"

import { apiJson, authApi, tokensApi } from "@/lib/api"

export const passkeysApi = {
  list() {
    return apiJson<PasskeysResponse>("/api/auth/passkeys")
  },
  registrationOptions() {
    return apiJson<PasskeyRegistrationOptions>(
      "/api/auth/passkeys/register/options",
      { method: "POST" }
    )
  },
  verifyRegistration(body: PasskeyRegistrationVerifyRequest) {
    return apiJson<PasskeySummary>("/api/auth/passkeys/register/verify", {
      method: "POST",
      json: body,
    })
  },
  rename(id: string, name: string) {
    return apiJson<PasskeySummary>(
      `/api/auth/passkeys/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        json: { name },
      }
    )
  },
  remove(id: string) {
    return apiJson<void>(`/api/auth/passkeys/${encodeURIComponent(id)}`, {
      method: "DELETE",
    })
  },
}

export const setupApi = {
  run() {
    return apiJson<SetupResponse>("/api/setup")
  },
}

/** Tokens the setup check creates for a few seconds; never shown to the owner. */
export const PROBE_TOKEN_NAME = "__setup_probe__"

export const tokensQueryKey = ["tokens"] as const
export const sessionsQueryKey = ["sessions"] as const
export const passkeysQueryKey = ["passkeys"] as const

export function tokensQueryOptions() {
  return queryOptions({
    queryKey: tokensQueryKey,
    queryFn: async () =>
      (await tokensApi.list()).filter(
        (token) => token.name !== PROBE_TOKEN_NAME
      ),
  })
}

export function sessionsQueryOptions() {
  return queryOptions({
    queryKey: sessionsQueryKey,
    queryFn: () => authApi.sessions(),
  })
}

export function passkeysQueryOptions() {
  return queryOptions({
    queryKey: passkeysQueryKey,
    queryFn: () => passkeysApi.list(),
  })
}

export function setupQueryOptions() {
  return queryOptions({
    queryKey: ["setup"] as const,
    queryFn: () => setupApi.run(),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
}
