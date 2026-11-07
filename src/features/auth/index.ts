/**
 * Auth — public surface. Session state lives in TanStack Query under `meQueryKey`.
 * TODO(wave2:settings): passkey sign-in (`/api/auth/passkeys/login/*`) on LoginPage once the
 * backend slice lands; session management UI lives in settings.
 */
export { meQueryKey, meQueryOptions, safeRedirect, useSession, useSignIn, useSignOut } from "./session"
export { LEGACY_CREDENTIALS_KEY, upgradeLegacyCredentials } from "./legacy"
