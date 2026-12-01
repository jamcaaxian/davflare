import type { LoginRequest } from "@shared/api"

import { authApi, isApiError } from "@/lib/api"
import { safeStorage } from "@/lib/storage"

/** The previous UI kept the owner's username + password in plain text here. */
export const LEGACY_CREDENTIALS_KEY = "flaredrive.auth"

export function readLegacyCredentials(): LoginRequest | null {
  const raw = safeStorage.getItem(LEGACY_CREDENTIALS_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<LoginRequest>
    if (
      typeof parsed.username === "string" &&
      typeof parsed.password === "string"
    ) {
      return { username: parsed.username, password: parsed.password }
    }
  } catch {
    // fall through
  }
  safeStorage.removeItem(LEGACY_CREDENTIALS_KEY)
  return null
}

/**
 * One-time upgrade: exchange stored legacy credentials for an HttpOnly session, then delete
 * the plaintext copy. Transient failures (offline, 5xx) keep it for the next attempt; any
 * definitive answer removes it.
 */
export async function upgradeLegacyCredentials(): Promise<boolean> {
  const credentials = readLegacyCredentials()
  if (!credentials) return false
  try {
    await authApi.login(credentials)
    safeStorage.removeItem(LEGACY_CREDENTIALS_KEY)
    return true
  } catch (error) {
    const transient =
      isApiError(error) && (error.isNetwork || error.status >= 500)
    if (!transient) safeStorage.removeItem(LEGACY_CREDENTIALS_KEY)
    return false
  }
}
