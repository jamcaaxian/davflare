/**
 * Auth — public surface. Session state lives in TanStack Query under `meQueryKey`.
 * Passkey sign-in (`/api/auth/passkeys/login/*`) lives in ./passkey; session management is in settings.
 */
export {
  meQueryKey,
  meQueryOptions,
  safeRedirect,
  signOutMutationKey,
  useSession,
  useSignIn,
  useSignOut,
} from "./session"
export { LEGACY_CREDENTIALS_KEY, upgradeLegacyCredentials } from "./legacy"
export {
  isPasskeyCancel,
  passkeysSupported,
  signInWithPasskey,
  usePasskeySignIn,
} from "./passkey"
