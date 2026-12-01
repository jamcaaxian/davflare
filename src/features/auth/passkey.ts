import { useMutation, useQueryClient } from "@tanstack/react-query"
import {
  browserSupportsWebAuthn,
  browserSupportsWebAuthnAutofill,
  startAuthentication,
} from "@simplewebauthn/browser"
import type {
  LoginResponse,
  MeResponse,
  PasskeyLoginOptions,
  PasskeyLoginVerifyRequest,
} from "@shared/api"

import { apiJson } from "@/lib/api"

import { meQueryOptions } from "./session"

export const passkeyLoginApi = {
  options() {
    return apiJson<PasskeyLoginOptions>("/api/auth/passkeys/login/options", {
      method: "POST",
      allowUnauthorized: true,
    })
  },
  verify(body: PasskeyLoginVerifyRequest) {
    return apiJson<LoginResponse>("/api/auth/passkeys/login/verify", {
      method: "POST",
      json: body,
      allowUnauthorized: true,
    })
  },
}

/** The user dismissed the system prompt (or a newer ceremony replaced this one). */
export function isPasskeyCancel(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "NotAllowedError" || error.name === "AbortError")
  )
}

export const passkeysSupported = () => browserSupportsWebAuthn()

export async function passkeysAutofillSupported(): Promise<boolean> {
  try {
    return await browserSupportsWebAuthnAutofill()
  } catch {
    return false
  }
}

/**
 * Run the passkey ceremony and exchange it for a session. Resolves `null` when the user cancelled
 * (nothing to report); throws `ApiError` (401 `passkey_invalid`, 429…) or a WebAuthn error otherwise.
 * `autofill` = conditional UI: the browser offers the passkey inside the username field.
 */
export async function signInWithPasskey({
  autofill = false,
}: { autofill?: boolean } = {}): Promise<LoginResponse | null> {
  const optionsJSON = await passkeyLoginApi.options()
  let response
  try {
    response = await startAuthentication({
      optionsJSON,
      useBrowserAutofill: autofill,
    })
  } catch (error) {
    if (isPasskeyCancel(error)) return null
    throw error
  }
  return passkeyLoginApi.verify({ response })
}

export function usePasskeySignIn() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: signInWithPasskey,
    onSuccess: (response) => {
      if (!response) return
      const me: MeResponse = {
        username: response.username,
        via: "session",
        session: response.session,
      }
      queryClient.setQueryData(meQueryOptions().queryKey, me)
    },
  })
}
