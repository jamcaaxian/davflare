/**
 * Passkeys (shared/api/passkeys.ts). Registration needs a browser session (a WebAuthn ceremony
 * only makes sense there); sign-in is public, rate-limited, and ends exactly like the password
 * sign-in (routes/auth.ts startSession).
 */
import type {
  AuthenticationResponseJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/server"
import type { PasskeysResponse } from "@shared/api/passkeys"
import { isSessionOwner, requireOwner, type Principal } from "../core/auth"
import { badRequest, HttpError, json, noContent, notFound } from "../core/http"
import { isRecord, readJson } from "../core/validate"
import { createRouter } from "../hono"
import {
  deletePasskey,
  invalidPasskey,
  isCredentialId,
  listPasskeys,
  loginOptions,
  registrationOptions,
  relyingParty,
  renamePasskey,
  toPasskeySummary,
  verifyLogin,
  verifyRegistration,
} from "../services/passkeys"
import {
  limitSignIn,
  notConfigured,
  ownerConfigured,
  startSession,
} from "./auth"

export const passkeysRoutes = createRouter()

function requireSession(principal: Principal): string {
  requireOwner(principal)
  if (!isSessionOwner(principal)) {
    throw new HttpError(
      403,
      "session_required",
      "Passkeys can only be added from a signed-in browser"
    )
  }
  return principal.sessionId
}

/** The JSON WebAuthn responses are opaque to us; the library validates them in depth. */
function credentialResponse<
  T extends RegistrationResponseJSON | AuthenticationResponseJSON,
>(body: unknown): T {
  if (!isRecord(body) || !isRecord(body.response)) throw badRequest()
  const response = body.response
  if (
    !isCredentialId(response.id) ||
    !isRecord(response.response) ||
    response.type !== "public-key"
  ) {
    throw invalidPasskey(400)
  }
  return response as unknown as T
}

passkeysRoutes.get("/", async (c) => {
  requireOwner(c.get("principal"))
  const payload: PasskeysResponse = {
    passkeys: (await listPasskeys(c.env.BUCKET)).map(toPasskeySummary),
  }
  return json(payload)
})

passkeysRoutes.post("/register/options", async (c) => {
  const sessionId = requireSession(c.get("principal"))
  return json(
    await registrationOptions(c.env, relyingParty(c.req.raw), sessionId)
  )
})

passkeysRoutes.post("/register/verify", async (c) => {
  const sessionId = requireSession(c.get("principal"))
  const body = await readJson(c.req.raw, 64 * 1024)
  const response = credentialResponse<RegistrationResponseJSON>(body)
  const name = isRecord(body) ? body.name : undefined
  const record = await verifyRegistration(
    c.env,
    relyingParty(c.req.raw),
    sessionId,
    { response, name }
  )
  return json(toPasskeySummary(record))
})

passkeysRoutes.post("/login/options", async (c) => {
  await limitSignIn(c.env, c.req.raw, "passkey-options")
  if (!ownerConfigured(c.env)) throw notConfigured()
  return json(await loginOptions(c.env, relyingParty(c.req.raw)))
})

passkeysRoutes.post("/login/verify", async (c) => {
  await limitSignIn(c.env, c.req.raw, "passkey-login")
  if (!ownerConfigured(c.env)) throw notConfigured()
  const response = credentialResponse<AuthenticationResponseJSON>(
    await readJson(c.req.raw, 64 * 1024)
  )
  await verifyLogin(c.env, relyingParty(c.req.raw), response)
  return startSession(c.env, c.req.raw)
})

passkeysRoutes.patch("/:id", async (c) => {
  requireOwner(c.get("principal"))
  const body = await readJson(c.req.raw, 4 * 1024)
  if (!isRecord(body) || typeof body.name !== "string" || !body.name.trim())
    throw badRequest()
  return json(
    toPasskeySummary(
      await renamePasskey(c.env.BUCKET, c.req.param("id"), body.name)
    )
  )
})

passkeysRoutes.delete("/:id", async (c) => {
  requireOwner(c.get("principal"))
  if (!(await deletePasskey(c.env.BUCKET, c.req.param("id"))))
    throw notFound("Passkey not found")
  return noContent()
})
