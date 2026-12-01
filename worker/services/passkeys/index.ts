/**
 * Passkeys (WebAuthn) for the owner — shared/api/passkeys.ts.
 *
 *   credentials  `_$flaredrive$/passkeys/{credentialId}.json`
 *   challenges   `_$flaredrive$/passkeys/challenges/{sha256(challenge)}.json`  single use, 5 min
 *
 * The challenge itself is the lookup key, so the browser never has to echo a separate id: the
 * library hands us the challenge it found in clientDataJSON and we consume the matching record.
 * Registration requires residentKey (discoverable credentials) so sign-in needs no username and
 * the login form can offer passkeys through browser autofill (conditional mediation).
 */
import * as SimpleWebAuthn from "@simplewebauthn/server"
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/server"
import {
  PASSKEY_NAME_MAX,
  type PasskeyDeviceType,
  type PasskeySummary,
} from "@shared/api/passkeys"
import { R2_KEYS } from "@shared/constants"
import { DEFAULT_CONCURRENCY, mapLimit } from "../../core/concurrency"
import { HttpError, notFound } from "../../core/http"
import {
  base64UrlDecode,
  base64UrlEncode,
  sha256Hex,
} from "../../core/security"
import type { Env } from "../../env"
import { registerMaintenance } from "../../scheduled"

/** The four ceremony functions we use; replaceable in tests (workerd has no module mocking). */
export type WebAuthnImplementation = Pick<
  typeof SimpleWebAuthn,
  | "generateRegistrationOptions"
  | "verifyRegistrationResponse"
  | "generateAuthenticationOptions"
  | "verifyAuthenticationResponse"
>

let webauthn: WebAuthnImplementation = SimpleWebAuthn

/**
 * Test seam: cryptographic verification is the library's job (and its own test suite's). Tests swap
 * in a fake that honours `expectedChallenge` to exercise our storage, single-use challenges and
 * sessions end to end. Pass `null` to restore the real library.
 */
export function setWebAuthnImplementation(
  next: Partial<WebAuthnImplementation> | null
): void {
  webauthn = next ? { ...SimpleWebAuthn, ...next } : SimpleWebAuthn
}

export const CHALLENGE_TTL_MS = 5 * 60 * 1000
const CHALLENGE_PREFIX = `${R2_KEYS.passkeys}challenges/`
const CREDENTIAL_ID_RE = /^[A-Za-z0-9_-]{16,1023}$/
const RP_NAME = "Davflare"

export interface PasskeyRecord {
  id: string
  name: string
  /** COSE public key, base64url. */
  publicKey: string
  counter: number
  transports: string[]
  deviceType: PasskeyDeviceType
  backedUp: boolean
  aaguid: string | null
  createdAt: string
  lastUsedAt: string | null
}

type ChallengePurpose = "register" | "login"

interface ChallengeRecord {
  purpose: ChallengePurpose
  expiresAt: number
  /** Registration challenges are bound to the session that asked for them. */
  sessionId: string | null
}

export interface RelyingParty {
  /** Hostname without port (WebAuthn RP ID). */
  id: string
  /** Exact origin the browser must report. */
  origin: string
}

export function relyingParty(request: Request): RelyingParty {
  const url = new URL(request.url)
  return { id: url.hostname, origin: url.origin }
}

export function invalidPasskey(
  status: 400 | 401 = 400,
  message = "Passkey verification failed"
): HttpError {
  return new HttpError(status, "passkey_invalid", message)
}

function credentialKey(id: string): string {
  return `${R2_KEYS.passkeys}${id}.json`
}

export function isCredentialId(id: unknown): id is string {
  return typeof id === "string" && CREDENTIAL_ID_RE.test(id)
}

export function cleanPasskeyName(raw: unknown, fallback = "Passkey"): string {
  const name = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : ""
  return (name || fallback).slice(0, PASSKEY_NAME_MAX)
}

export function toPasskeySummary(record: PasskeyRecord): PasskeySummary {
  return {
    id: record.id,
    name: record.name,
    createdAt: record.createdAt,
    lastUsedAt: record.lastUsedAt,
    deviceType: record.deviceType,
    backedUp: record.backedUp,
    transports: record.transports,
  }
}

/* -------------------------------------------------------------------------------------------- */
/* Credential records                                                                          */

async function readJsonObject<T>(
  bucket: R2Bucket,
  key: string
): Promise<T | null> {
  const object = await bucket.get(key)
  if (!object) return null
  try {
    return (await object.json()) as T
  } catch {
    return null
  }
}

export async function getPasskey(
  bucket: R2Bucket,
  id: string
): Promise<PasskeyRecord | null> {
  if (!isCredentialId(id)) return null
  return readJsonObject<PasskeyRecord>(bucket, credentialKey(id))
}

async function savePasskey(
  bucket: R2Bucket,
  record: PasskeyRecord
): Promise<void> {
  await bucket.put(credentialKey(record.id), JSON.stringify(record), {
    httpMetadata: { contentType: "application/json" },
  })
}

/** Every credential, newest first. */
export async function listPasskeys(bucket: R2Bucket): Promise<PasskeyRecord[]> {
  const keys: string[] = []
  let cursor: string | undefined
  do {
    // The delimiter keeps the challenges/ subtree out of the listing.
    const listing = await bucket.list({
      prefix: R2_KEYS.passkeys,
      delimiter: "/",
      cursor,
    })
    for (const object of listing.objects)
      if (object.key.endsWith(".json")) keys.push(object.key)
    cursor = listing.truncated ? listing.cursor : undefined
  } while (cursor)
  const records = await mapLimit(keys, DEFAULT_CONCURRENCY, (key) =>
    readJsonObject<PasskeyRecord>(bucket, key)
  )
  return records
    .filter(
      (record): record is PasskeyRecord =>
        record !== null && isCredentialId(record.id)
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function renamePasskey(
  bucket: R2Bucket,
  id: string,
  name: unknown
): Promise<PasskeyRecord> {
  const record = await getPasskey(bucket, id)
  if (!record) throw notFound("Passkey not found")
  const next = { ...record, name: cleanPasskeyName(name, record.name) }
  await savePasskey(bucket, next)
  return next
}

export async function deletePasskey(
  bucket: R2Bucket,
  id: string
): Promise<boolean> {
  if (!isCredentialId(id)) return false
  const key = credentialKey(id)
  const existed = (await bucket.head(key)) !== null
  if (existed) await bucket.delete(key)
  return existed
}

/* -------------------------------------------------------------------------------------------- */
/* Challenges                                                                                   */

async function challengeKey(challenge: string): Promise<string> {
  return `${CHALLENGE_PREFIX}${await sha256Hex(challenge)}.json`
}

async function storeChallenge(
  bucket: R2Bucket,
  challenge: string,
  purpose: ChallengePurpose,
  sessionId: string | null
): Promise<void> {
  const record: ChallengeRecord = {
    purpose,
    expiresAt: Date.now() + CHALLENGE_TTL_MS,
    sessionId,
  }
  await bucket.put(await challengeKey(challenge), JSON.stringify(record), {
    httpMetadata: { contentType: "application/json" },
  })
}

/** True when `challenge` was issued for `purpose` (and session), is unexpired and unused. */
async function consumeChallenge(
  bucket: R2Bucket,
  challenge: string,
  purpose: ChallengePurpose,
  sessionId: string | null
): Promise<boolean> {
  if (
    typeof challenge !== "string" ||
    challenge.length < 16 ||
    challenge.length > 512
  )
    return false
  const key = await challengeKey(challenge)
  const record = await readJsonObject<ChallengeRecord>(bucket, key)
  if (!record) return false
  await bucket.delete(key)
  if (record.purpose !== purpose || record.expiresAt <= Date.now()) return false
  return purpose === "login" || record.sessionId === sessionId
}

/** Cron: drop challenges nobody came back for. */
export async function purgeStaleChallenges(
  bucket: R2Bucket,
  now = Date.now()
): Promise<number> {
  const stale: string[] = []
  let cursor: string | undefined
  do {
    const listing = await bucket.list({ prefix: CHALLENGE_PREFIX, cursor })
    for (const object of listing.objects) {
      if (now - object.uploaded.getTime() > CHALLENGE_TTL_MS * 2)
        stale.push(object.key)
    }
    cursor = listing.truncated ? listing.cursor : undefined
  } while (cursor)
  for (let i = 0; i < stale.length; i += 1000)
    await bucket.delete(stale.slice(i, i + 1000))
  return stale.length
}

registerMaintenance({
  name: "passkey-challenges",
  run: (env) => purgeStaleChallenges(env.BUCKET),
})

/* -------------------------------------------------------------------------------------------- */
/* Ceremonies                                                                                   */

/** Stable WebAuthn user handle for the single owner account. */
async function ownerUserHandle(
  username: string
): Promise<Uint8Array<ArrayBuffer>> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`davflare-owner:${username}`)
  )
  return new Uint8Array(digest).slice(0, 16)
}

export async function registrationOptions(
  env: Env,
  rp: RelyingParty,
  sessionId: string
): Promise<PublicKeyCredentialCreationOptionsJSON> {
  const username = env.WEBDAV_USERNAME?.trim() || "owner"
  const existing = await listPasskeys(env.BUCKET)
  const options = await webauthn.generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: rp.id,
    userName: username,
    userDisplayName: username,
    userID: await ownerUserHandle(username),
    attestationType: "none",
    excludeCredentials: existing.map((record) => ({
      id: record.id,
      transports: record.transports,
    })),
    authenticatorSelection: {
      residentKey: "required",
      userVerification: "preferred",
    },
  })
  await storeChallenge(env.BUCKET, options.challenge, "register", sessionId)
  return options
}

export async function verifyRegistration(
  env: Env,
  rp: RelyingParty,
  sessionId: string,
  input: { response: RegistrationResponseJSON; name?: unknown }
): Promise<PasskeyRecord> {
  let verification: Awaited<
    ReturnType<WebAuthnImplementation["verifyRegistrationResponse"]>
  >
  try {
    verification = await webauthn.verifyRegistrationResponse({
      response: input.response,
      expectedChallenge: (challenge) =>
        consumeChallenge(env.BUCKET, challenge, "register", sessionId),
      expectedOrigin: rp.origin,
      expectedRPID: rp.id,
      requireUserVerification: false,
    })
  } catch (error) {
    throw invalidPasskey(
      400,
      error instanceof Error ? error.message : undefined
    )
  }
  if (!verification.verified) throw invalidPasskey(400)
  const info = verification.registrationInfo
  const record: PasskeyRecord = {
    id: info.credential.id,
    name: cleanPasskeyName(input.name),
    publicKey: base64UrlEncode(info.credential.publicKey),
    counter: info.credential.counter,
    transports:
      info.credential.transports ?? input.response.response.transports ?? [],
    deviceType: info.credentialDeviceType,
    backedUp: info.credentialBackedUp,
    aaguid: info.aaguid ?? null,
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  }
  if (!isCredentialId(record.id)) throw invalidPasskey(400)
  await savePasskey(env.BUCKET, record)
  return record
}

export async function loginOptions(
  env: Env,
  rp: RelyingParty
): Promise<PublicKeyCredentialRequestOptionsJSON> {
  const options = await webauthn.generateAuthenticationOptions({
    rpID: rp.id,
    userVerification: "preferred",
  })
  await storeChallenge(env.BUCKET, options.challenge, "login", null)
  return options
}

/** Verify an assertion; on success the credential's counter and last-used time are updated. */
export async function verifyLogin(
  env: Env,
  rp: RelyingParty,
  response: AuthenticationResponseJSON
): Promise<PasskeyRecord> {
  const record = await getPasskey(env.BUCKET, response.id)
  if (!record) throw invalidPasskey(401, "Unknown passkey")
  let verification: Awaited<
    ReturnType<WebAuthnImplementation["verifyAuthenticationResponse"]>
  >
  try {
    verification = await webauthn.verifyAuthenticationResponse({
      response,
      expectedChallenge: (challenge) =>
        consumeChallenge(env.BUCKET, challenge, "login", null),
      expectedOrigin: rp.origin,
      expectedRPID: rp.id,
      credential: {
        id: record.id,
        publicKey: base64UrlDecode(record.publicKey) as Uint8Array<ArrayBuffer>,
        counter: record.counter,
        transports: record.transports,
      },
      requireUserVerification: false,
    })
  } catch (error) {
    throw invalidPasskey(
      401,
      error instanceof Error ? error.message : undefined
    )
  }
  if (!verification.verified) throw invalidPasskey(401)
  const next: PasskeyRecord = {
    ...record,
    counter: verification.authenticationInfo.newCounter,
    backedUp: verification.authenticationInfo.credentialBackedUp,
    lastUsedAt: new Date().toISOString(),
  }
  await savePasskey(env.BUCKET, next)
  return next
}
