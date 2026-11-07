/**
 * Slice: auth/passkeys. Implements `/api/auth/passkeys/{register,login}/{options,verify}` and
 * `GET/DELETE /api/auth/passkeys[/:id]` with @simplewebauthn/server; credentials at
 * `_$flaredrive$/passkeys/{credentialId}.json`; a successful login creates a session exactly like
 * `POST /api/auth/login` (worker/core/auth/sessions.ts createSession). Add shared/api/passkeys.ts.
 */
import { placeholderRouter } from "./placeholder"

export const passkeysRoutes = placeholderRouter("/api/auth/passkeys")
