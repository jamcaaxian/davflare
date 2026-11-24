import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import type { LoginRequest, MeResponse } from "@shared/api"

import { authApi } from "@/lib/api"

import { upgradeLegacyCredentials } from "./legacy"

export const meQueryKey = ["me"] as const

async function fetchSession(): Promise<MeResponse | null> {
  const me = await authApi.me()
  if (me) return me
  return (await upgradeLegacyCredentials()) ? authApi.me() : null
}

/** The signed-in owner (`null` = signed out). Used by the router guard and the shell. */
export function meQueryOptions() {
  return queryOptions({
    queryKey: meQueryKey,
    queryFn: fetchSession,
    staleTime: 5 * 60_000,
    // Signed-out is `null`, not an error; only network/5xx failures throw, and those use the client's
    // default retry (twice with backoff) so one transient error does not crash the app shell.
  })
}

export function useSession() {
  return useQuery(meQueryOptions())
}

export function useSignIn() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: LoginRequest) => authApi.login(body),
    onSuccess: (response) => {
      const me: MeResponse = {
        username: response.username,
        via: "session",
        session: response.session,
      }
      queryClient.setQueryData(meQueryOptions().queryKey, me)
    },
  })
}

export function useSignOut() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  return useMutation({
    mutationFn: () => authApi.logout(),
    onSettled: async () => {
      queryClient.clear()
      queryClient.setQueryData(meQueryOptions().queryKey, null)
      await navigate({ to: "/login", search: { redirect: undefined } })
    },
  })
}

/** Only same-app relative paths are valid post-login destinations. */
export function safeRedirect(target: string | undefined): string {
  if (!target || !target.startsWith("/") || target.startsWith("//"))
    return "/files"
  if (target.startsWith("/login")) return "/files"
  return target
}
