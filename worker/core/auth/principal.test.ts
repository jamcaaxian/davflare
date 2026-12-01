import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { DEFAULT_FEATURE_FLAGS, type FeatureFlags } from "@shared/api/config"
import { R2_KEYS } from "@shared/constants"
import {
  basicHeader,
  bucket,
  ORIGIN,
  ownerBasic,
  seedLegacyToken,
  useFreshState,
} from "../../test/helpers"
import { sha256Hex } from "../security"
import { isOwnerCredentials } from "./basic"
import { resolvePrincipal } from "./principal"
import { createSession } from "./sessions"
import { createToken, findToken, tokenIndexKey } from "./tokens"

const FLAGS: FeatureFlags = { ...DEFAULT_FEATURE_FLAGS }

function request(headers: Record<string, string> = {}) {
  return new Request(`${ORIGIN}/api/list`, { headers })
}

async function resolve(
  headers: Record<string, string> = {},
  flags: FeatureFlags = FLAGS
) {
  return resolvePrincipal(request(headers), env, flags)
}

describe("resolvePrincipal", () => {
  useFreshState()

  it("is public without credentials", async () => {
    expect((await resolve()).principal).toEqual({ kind: "public" })
  })

  it("recognises the owner's Basic credentials", async () => {
    expect((await resolve({ Authorization: ownerBasic() })).principal).toEqual({
      kind: "owner",
      via: "basic",
    })
  })

  it("rejects wrong Basic credentials", async () => {
    const { principal } = await resolve({
      Authorization: basicHeader("admin", "nope"),
    })
    expect(principal).toEqual({ kind: "public", failure: "bad_credentials" })
  })

  it("fails closed when owner credentials are not configured", async () => {
    expect(
      await isOwnerCredentials(
        { ...env, WEBDAV_PASSWORD: "" },
        { username: "admin", password: "" }
      )
    ).toBe(false)
    expect(
      await isOwnerCredentials(
        { ...env, WEBDAV_USERNAME: undefined },
        { username: "", password: "test-password" }
      )
    ).toBe(false)
  })

  it("accepts a legacy token via Bearer and X-Api-Key with legacy scopes", async () => {
    await seedLegacyToken("fd_legacy_key_123456")
    const variants: Record<string, string>[] = [
      { Authorization: "Bearer fd_legacy_key_123456" },
      { "X-Api-Key": "fd_legacy_key_123456" },
    ]
    for (const headers of variants) {
      const { principal, token } = await resolve(headers)
      expect(principal).toMatchObject({
        kind: "token",
        scopes: ["api", "mcp"],
        readOnly: false,
        root: null,
      })
      expect(token?.record.name).toBe("legacy")
    }
  })

  it("accepts a token as the Basic password (per-device WebDAV credentials)", async () => {
    await seedLegacyToken("fd_device_token_0001", {
      scopes: ["webdav"],
      readOnly: true,
      root: "/Photos/",
      kind: "device",
    })
    const { principal } = await resolve({
      Authorization: basicHeader("phone", "fd_device_token_0001"),
    })
    expect(principal).toEqual({
      kind: "token",
      tokenId: expect.any(String),
      scopes: ["webdav"],
      readOnly: true,
      root: "Photos",
    })
  })

  it("reports invalid, expired and disabled tokens", async () => {
    await seedLegacyToken("fd_expired_token_01", {
      expiresAt: "2020-01-01T00:00:00.000Z",
    })
    await seedLegacyToken("fd_valid_token_0001")
    expect(
      (await resolve({ Authorization: "Bearer fd_bogus" })).principal
    ).toEqual({ kind: "public", failure: "token_invalid" })
    expect(
      (await resolve({ Authorization: "Bearer fd_expired_token_01" })).principal
    ).toEqual({
      kind: "public",
      failure: "token_expired",
    })
    const off = { ...FLAGS, apiKey: false }
    expect(
      (await resolve({ Authorization: "Bearer fd_valid_token_0001" }, off))
        .principal
    ).toEqual({
      kind: "public",
      failure: "token_disabled",
    })
    expect(
      (
        await resolve(
          { Authorization: basicHeader("x", "fd_valid_token_0001") },
          off
        )
      ).principal
    ).toEqual({
      kind: "public",
      failure: "token_disabled",
    })
  })

  it("resolves a valid session cookie and flags a stale one", async () => {
    const session = await createSession(bucket(), request())
    const ok = await resolve({ Cookie: `__Host-df_session=${session.value}` })
    expect(ok.principal).toEqual({
      kind: "owner",
      via: "session",
      sessionId: session.record.id,
    })
    expect(ok.refreshSession).toBe(false)
    const forged = await resolve({
      Cookie: `df_session=${session.record.id}.not-the-secret-at-all-xxxx`,
    })
    expect(forged.principal).toEqual({
      kind: "public",
      failure: "session_invalid",
    })
    expect(forged.clearSessionCookie).toBe(true)
  })

  it("lets an explicit Basic owner win over a stale cookie", async () => {
    const { principal, clearSessionCookie } = await resolve({
      Cookie:
        "df_session=0123456789abcdef0123456789abcdef.stale-secret-value-xxxx",
      Authorization: ownerBasic(),
    })
    expect(principal).toEqual({ kind: "owner", via: "basic" })
    expect(clearSessionCookie).toBe(true)
  })
})

describe("token index", () => {
  useFreshState()

  it("backfills legacy records once, then answers misses without scanning", async () => {
    const legacy = await seedLegacyToken("fd_legacy_backfill_1")
    const found = await findToken(bucket(), "fd_legacy_backfill_1")
    expect(found?.record.id).toBe(legacy.id)
    expect(await bucket().head(tokenIndexKey(legacy.keyHash))).not.toBeNull()
    expect(
      await bucket().head(`${R2_KEYS.apiKeyIndex}.complete`)
    ).not.toBeNull()
    // a later legacy-style record without an index entry is not found any more (index is complete)
    await seedLegacyToken("fd_written_out_of_band")
    expect(await findToken(bucket(), "fd_written_out_of_band")).toBeNull()
  })

  it("indexes tokens on creation and drops dangling index entries", async () => {
    const record = await createToken(bucket(), {
      name: "new",
      rawKey: "fd_new_token_000001",
      expiresAt: null,
      createdBy: "admin",
    })
    expect(await bucket().head(tokenIndexKey(record.keyHash))).not.toBeNull()
    await bucket().delete(`${R2_KEYS.apiKeys}${record.id}.json`)
    const { clearAllCaches } = await import("../cache")
    clearAllCaches()
    expect(await findToken(bucket(), "fd_new_token_000001")).toBeNull()
    expect(
      await bucket().head(tokenIndexKey(await sha256Hex("fd_new_token_000001")))
    ).toBeNull()
  })
})
