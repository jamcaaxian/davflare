/**
 * Passkeys (WebAuthn) — an optional, phishing-resistant second way for the owner to sign in.
 * New in v2. Credentials live at `_$flaredrive$/passkeys/{credentialId}.json`; pending challenges at
 * `_$flaredrive$/passkeys/challenges/{sha256(challenge)}.json` (single use, 5-minute TTL).
 *
 * POST   /api/auth/passkeys/register/options  owner session → 200 PasskeyRegistrationOptions
 *                                             | 403 `session_required` (Basic/token callers)
 * POST   /api/auth/passkeys/register/verify   owner session, PasskeyRegistrationVerifyRequest
 *                                             → 200 PasskeySummary | 400 `passkey_invalid`
 * POST   /api/auth/passkeys/login/options     public (rate-limited) → 200 PasskeyLoginOptions
 * POST   /api/auth/passkeys/login/verify      public (rate-limited), PasskeyLoginVerifyRequest
 *                                             → 200 LoginResponse + Set-Cookie (same session as
 *                                               POST /api/auth/login) | 401 `passkey_invalid`
 * GET    /api/auth/passkeys                   owner → 200 PasskeysResponse
 * PATCH  /api/auth/passkeys/:id               owner, { name } → 200 PasskeySummary | 404
 * DELETE /api/auth/passkeys/:id               owner → 204 | 404
 *
 * The relying party ID is the request's hostname, so passkeys registered on one domain only work
 * there (moving the drive to a new domain means registering again; passwords keep working).
 */
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/browser"
import type { LoginResponse } from "./auth"

export type PasskeyDeviceType = "singleDevice" | "multiDevice"

export interface PasskeySummary {
  /** WebAuthn credential id (base64url). */
  id: string
  name: string
  createdAt: string
  lastUsedAt: string | null
  /** `multiDevice` = synced (iCloud Keychain, Google Password Manager, 1Password…). */
  deviceType: PasskeyDeviceType
  backedUp: boolean
  transports: string[]
}

export interface PasskeysResponse {
  passkeys: PasskeySummary[]
}

export type PasskeyRegistrationOptions = PublicKeyCredentialCreationOptionsJSON

export interface PasskeyRegistrationVerifyRequest {
  response: RegistrationResponseJSON
  /** Display name; defaults to "Passkey". */
  name?: string
}

export type PasskeyLoginOptions = PublicKeyCredentialRequestOptionsJSON

export interface PasskeyLoginVerifyRequest {
  response: AuthenticationResponseJSON
}

export type PasskeyLoginVerifyResponse = LoginResponse

export interface PasskeyRenameRequest {
  name: string
}

export const PASSKEY_NAME_MAX = 64
