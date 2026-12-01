import { env } from "cloudflare:workers"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { R2_KEYS } from "@shared/constants"
import {
  purgeStaleChallenges,
  setWebAuthnImplementation,
  type WebAuthnImplementation,
} from "../services/passkeys"
import { call, login, ORIGIN, ownerBasic, useFreshState } from "../test/helpers"

/**
 * The cryptography is @simplewebauthn/server's job (and its own test suite's). Here the library is
 * replaced by a fake that honours the one thing our code must get right — the `expectedChallenge`
 * callback — so the full HTTP flow, storage, single-use challenges and sessions are exercised.
 */
const fake = {
  /** The challenge the "browser" signs. */
  clientChallenge: "",
  credentialId: "Y3JlZGVudGlhbC1pZC0wMDE",
  counter: 0,
}

type Opts<K extends keyof WebAuthnImplementation> = Parameters<
  WebAuthnImplementation[K]
>[0]
type Result<K extends keyof WebAuthnImplementation> = Awaited<
  ReturnType<WebAuthnImplementation[K]>
>

const fakeImplementation: WebAuthnImplementation = {
  async generateRegistrationOptions(opts: Opts<"generateRegistrationOptions">) {
    return {
      challenge: `reg-${crypto.randomUUID()}`,
      rp: { id: opts.rpID, name: opts.rpName },
      user: { id: "dXNlcg", name: opts.userName, displayName: opts.userName },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
    } as Result<"generateRegistrationOptions">
  },
  async verifyRegistrationResponse(opts: Opts<"verifyRegistrationResponse">) {
    const expected = opts.expectedChallenge
    if (
      typeof expected !== "function" ||
      !(await expected(fake.clientChallenge))
    ) {
      throw new Error("Unexpected registration response challenge")
    }
    return {
      verified: true,
      registrationInfo: {
        credential: {
          id: fake.credentialId,
          publicKey: new Uint8Array([1, 2, 3, 4]),
          counter: 0,
          transports: ["internal", "hybrid"],
        },
        credentialDeviceType: "multiDevice",
        credentialBackedUp: true,
        aaguid: "00000000-0000-0000-0000-000000000000",
      },
    } as Result<"verifyRegistrationResponse">
  },
  async generateAuthenticationOptions(
    opts: Opts<"generateAuthenticationOptions">
  ) {
    return {
      challenge: `login-${crypto.randomUUID()}`,
      rpId: opts.rpID,
      allowCredentials: [],
    } as Result<"generateAuthenticationOptions">
  },
  async verifyAuthenticationResponse(
    opts: Opts<"verifyAuthenticationResponse">
  ) {
    const expected = opts.expectedChallenge
    if (
      typeof expected !== "function" ||
      !(await expected(fake.clientChallenge))
    ) {
      throw new Error("Unexpected authentication response challenge")
    }
    fake.counter = Math.max(fake.counter, opts.credential.counter) + 1
    return {
      verified: true,
      authenticationInfo: {
        credentialID: opts.credential.id,
        newCounter: fake.counter,
        userVerified: true,
        credentialDeviceType: "multiDevice",
        credentialBackedUp: true,
        origin: ORIGIN,
        rpID: "drive.test",
      },
    } as Result<"verifyAuthenticationResponse">
  },
}

beforeAll(() => setWebAuthnImplementation(fakeImplementation))
afterAll(() => setWebAuthnImplementation(null))

function registrationResponse(id = fake.credentialId) {
  return {
    id,
    rawId: id,
    type: "public-key",
    response: {
      clientDataJSON: "e30",
      attestationObject: "o2Nm",
      transports: ["internal"],
    },
    clientExtensionResults: {},
  }
}

function authenticationResponse(id = fake.credentialId) {
  return {
    id,
    rawId: id,
    type: "public-key",
    response: {
      clientDataJSON: "e30",
      authenticatorData: "YQ",
      signature: "c2ln",
      userHandle: "dXNlcg",
    },
    clientExtensionResults: {},
  }
}

async function register(cookie: string, name = "MacBook Pro · Touch ID") {
  const options = await call("/api/auth/passkeys/register/options", {
    method: "POST",
    cookie,
    headers: { Origin: ORIGIN },
  })
  expect(options.status).toBe(200)
  const body = (await options.json()) as {
    challenge: string
    rp: { id: string }
  }
  expect(body.rp.id).toBe("drive.test")
  fake.clientChallenge = body.challenge
  return call("/api/auth/passkeys/register/verify", {
    method: "POST",
    cookie,
    headers: { Origin: ORIGIN },
    json: { response: registrationResponse(), name },
  })
}

async function signInWithPasskey(id = fake.credentialId) {
  const options = await call("/api/auth/passkeys/login/options", {
    method: "POST",
  })
  expect(options.status).toBe(200)
  fake.clientChallenge = (
    (await options.json()) as { challenge: string }
  ).challenge
  return call("/api/auth/passkeys/login/verify", {
    method: "POST",
    json: { response: authenticationResponse(id) },
  })
}

describe("passkeys", () => {
  useFreshState()

  it("only lets a signed-in browser register", async () => {
    expect(
      (await call("/api/auth/passkeys/register/options", { method: "POST" }))
        .status
    ).toBe(401)
    const basic = await call("/api/auth/passkeys/register/options", {
      method: "POST",
      headers: { Authorization: ownerBasic(), Accept: "application/json" },
    })
    expect(basic.status).toBe(403)
    expect(
      ((await basic.json()) as { error: { code: string } }).error.code
    ).toBe("session_required")
  })

  it("registers, lists, renames and deletes a passkey", async () => {
    const cookie = await login()
    const created = await register(cookie)
    expect(created.status).toBe(200)
    expect(await created.json()).toMatchObject({
      id: fake.credentialId,
      name: "MacBook Pro · Touch ID",
      deviceType: "multiDevice",
      backedUp: true,
      lastUsedAt: null,
    })

    const listed = (await (
      await call("/api/auth/passkeys", { cookie })
    ).json()) as { passkeys: { id: string }[] }
    expect(listed.passkeys.map((p) => p.id)).toEqual([fake.credentialId])

    const renamed = await call(`/api/auth/passkeys/${fake.credentialId}`, {
      method: "PATCH",
      cookie,
      headers: { Origin: ORIGIN },
      json: { name: "  iPhone  " },
    })
    expect(((await renamed.json()) as { name: string }).name).toBe("iPhone")

    const deleted = await call(`/api/auth/passkeys/${fake.credentialId}`, {
      method: "DELETE",
      cookie,
      headers: { Origin: ORIGIN },
    })
    expect(deleted.status).toBe(204)
    const again = await call(`/api/auth/passkeys/${fake.credentialId}`, {
      method: "DELETE",
      cookie,
      headers: { Origin: ORIGIN },
    })
    expect(again.status).toBe(404)
  })

  it("consumes every challenge exactly once", async () => {
    const cookie = await login()
    expect((await register(cookie)).status).toBe(200)
    // Replaying the same signed response must fail: its challenge is gone.
    const replay = await call("/api/auth/passkeys/register/verify", {
      method: "POST",
      cookie,
      headers: { Origin: ORIGIN, Accept: "application/json" },
      json: { response: registrationResponse() },
    })
    expect(replay.status).toBe(400)
    expect(
      ((await replay.json()) as { error: { code: string } }).error.code
    ).toBe("passkey_invalid")
  })

  it("binds registration challenges to the session that asked for them", async () => {
    const first = await login()
    const second = await login()
    const options = await call("/api/auth/passkeys/register/options", {
      method: "POST",
      cookie: first,
      headers: { Origin: ORIGIN },
    })
    fake.clientChallenge = (
      (await options.json()) as { challenge: string }
    ).challenge
    const stolen = await call("/api/auth/passkeys/register/verify", {
      method: "POST",
      cookie: second,
      headers: { Origin: ORIGIN },
      json: { response: registrationResponse() },
    })
    expect(stolen.status).toBe(400)
  })

  it("signs in with a passkey, issuing a normal session and bumping the counter", async () => {
    const cookie = await login()
    expect((await register(cookie)).status).toBe(200)

    const res = await signInWithPasskey()
    expect(res.status).toBe(200)
    const sessionCookie = (res.headers.get("Set-Cookie") ?? "").split(";")[0]!
    expect(sessionCookie).toMatch(/df_session=/)
    const me = await call("/api/auth/me", { cookie: sessionCookie })
    expect(me.status).toBe(200)
    expect(((await me.json()) as { via: string }).via).toBe("session")

    const record = JSON.parse(
      await (await env.BUCKET.get(
        `${R2_KEYS.passkeys}${fake.credentialId}.json`
      ))!.text()
    ) as { counter: number; lastUsedAt: string | null }
    expect(record.counter).toBeGreaterThan(0)
    expect(record.lastUsedAt).not.toBeNull()
  })

  it("rejects unknown credentials and expired challenges", async () => {
    expect((await signInWithPasskey("dW5rbm93bi1jcmVkZW50aWFs")).status).toBe(
      401
    )

    const cookie = await login()
    expect((await register(cookie)).status).toBe(200)
    const options = await call("/api/auth/passkeys/login/options", {
      method: "POST",
    })
    fake.clientChallenge = (
      (await options.json()) as { challenge: string }
    ).challenge
    // Age every pending challenge past its TTL.
    const pending = await env.BUCKET.list({
      prefix: `${R2_KEYS.passkeys}challenges/`,
    })
    for (const object of pending.objects) {
      const record = JSON.parse(
        await (await env.BUCKET.get(object.key))!.text()
      ) as { expiresAt: number }
      await env.BUCKET.put(
        object.key,
        JSON.stringify({ ...record, expiresAt: Date.now() - 1 })
      )
    }
    const res = await call("/api/auth/passkeys/login/verify", {
      method: "POST",
      json: { response: authenticationResponse() },
    })
    expect(res.status).toBe(401)
  })

  it("rejects malformed responses before touching the library", async () => {
    const res = await call("/api/auth/passkeys/login/verify", {
      method: "POST",
      json: {
        response: { id: "../../config", type: "public-key", response: {} },
      },
    })
    expect(res.status).toBe(400)
  })

  it("purges challenges nobody came back for", async () => {
    await call("/api/auth/passkeys/login/options", { method: "POST" })
    await call("/api/auth/passkeys/login/options", { method: "POST" })
    expect(await purgeStaleChallenges(env.BUCKET)).toBe(0)
    expect(
      await purgeStaleChallenges(env.BUCKET, Date.now() + 60 * 60 * 1000)
    ).toBe(2)
    expect(
      (await env.BUCKET.list({ prefix: `${R2_KEYS.passkeys}challenges/` }))
        .objects
    ).toHaveLength(0)
  })

  it("keeps the challenges subtree out of the credential list", async () => {
    await call("/api/auth/passkeys/login/options", { method: "POST" })
    const res = await call("/api/auth/passkeys", {
      headers: { Authorization: ownerBasic() },
    })
    expect(((await res.json()) as { passkeys: unknown[] }).passkeys).toEqual([])
  })
})
