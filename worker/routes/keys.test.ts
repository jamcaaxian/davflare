import { describe, expect, it } from "vitest"
import type { CreateTokenResponse, TokenSummary } from "@shared/api/tokens"
import { R2_KEYS } from "@shared/constants"
import {
  bucket,
  call,
  createToken,
  login,
  ORIGIN,
  ownerBasic,
  seedLegacyToken,
  useFreshState,
} from "../test/helpers"
import { findToken, touchLastUsed } from "../core/auth/tokens"
import { clearAllCaches } from "../core/cache"

const owner = { Authorization: ownerBasic() }

describe("/api/keys (legacy contract)", () => {
  useFreshState()

  it("GET requires the owner and lists newest first without hashes", async () => {
    expect((await call("/api/keys")).status).toBe(401)
    await seedLegacyToken("fd_old_key_000000001", {
      id: "a",
      name: "old",
      prefix: "fd_old",
      createdAt: "2026-01-01T00:00:00.000Z",
    })
    await seedLegacyToken("fd_new_key_000000001", {
      id: "b",
      name: "new",
      prefix: "fd_new",
      createdAt: "2026-03-01T00:00:00.000Z",
      expiresAt: "2099-01-01T00:00:00.000Z",
      createdBy: "user",
      lastUsedAt: "2026-04-01T00:00:00.000Z",
    })
    await bucket().put(`${R2_KEYS.apiKeys}broken.json`, "{oops")
    await bucket().put(`${R2_KEYS.apiKeys}extra.txt`, "not json record")
    const res = await call("/api/keys", { headers: owner })
    expect(res.status).toBe(200)
    const keys = (await res.json()) as TokenSummary[]
    expect(keys.map((key) => key.id)).toEqual(["b", "a"])
    expect(keys[0]).toMatchObject({
      name: "new",
      prefix: "fd_new",
      createdBy: "user",
      lastUsedAt: "2026-04-01T00:00:00.000Z",
    })
    // v2 defaults for legacy records
    expect(keys[1]).toMatchObject({
      scopes: ["api", "mcp"],
      readOnly: false,
      root: null,
      kind: "api",
      createdBy: null,
    })
    for (const key of keys)
      expect(
        (key as unknown as Record<string, unknown>).keyHash
      ).toBeUndefined()
  })

  it("tokens cannot manage tokens (401, like legacy)", async () => {
    const { key } = await createToken({ name: "suite" })
    const res = await call("/api/keys?id=x", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
    })
    expect(res.status).toBe(401)
  })

  it("POST generates an fd_ key and stores only its hash", async () => {
    const res = await call("/api/keys", {
      method: "POST",
      json: { name: "ci" },
      headers: owner,
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as CreateTokenResponse
    expect(body.key).toMatch(/^fd_[0-9a-f]{64}$/)
    expect(body.prefix).toBe(body.key.slice(0, 8))
    expect(body.createdBy).toBe("admin")
    expect(body.expiresAt).toBeNull()
    const stored = await (await bucket().get(
      `${R2_KEYS.apiKeys}${body.id}.json`
    ))!.json<Record<string, unknown>>()
    expect(stored.keyHash).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.stringify(stored)).not.toContain(body.key)
    // the key works right away
    expect(
      (
        await call("/api/list?path=", {
          headers: { Authorization: `Bearer ${body.key}` },
        })
      ).status
    ).toBe(200)
  })

  it("POST validates input with the legacy messages", async () => {
    const custom = await call("/api/keys", {
      method: "POST",
      json: { name: "x", key: "my-custom-key" },
      headers: owner,
    })
    expect(((await custom.json()) as CreateTokenResponse).key).toBe(
      "my-custom-key"
    )
    for (const [payload, message] of [
      [{ name: "x", key: "abc" }, "自定义密钥需为 8–256 位且不含空白"],
      [{ name: "x", key: "ab cd efgh" }, "自定义密钥需为 8–256 位且不含空白"],
      [{ name: "  " }, "请填写密钥名称"],
    ] as const) {
      const res = await call("/api/keys", {
        method: "POST",
        json: payload,
        headers: owner,
      })
      expect(res.status).toBe(400)
      expect(await res.text()).toBe(message)
    }
    const badJson = await call("/api/keys", {
      method: "POST",
      body: "{nope",
      headers: owner,
    })
    expect(badJson.status).toBe(400)
    expect(await badJson.text()).toBe("Bad Request")
  })

  it("POST converts expiresInHours into expiresAt", async () => {
    const res = await call("/api/keys", {
      method: "POST",
      json: { name: "x", expiresInHours: 24 },
      headers: owner,
    })
    const { expiresAt } = (await res.json()) as CreateTokenResponse
    const delta = Date.parse(expiresAt!) - Date.now()
    expect(delta).toBeGreaterThan(23.9 * 3600 * 1000)
    expect(delta).toBeLessThanOrEqual(24 * 3600 * 1000)
  })

  it("DELETE removes the record and its index entry; missing id is 400", async () => {
    const { id, key } = await createToken({ name: "doomed" })
    const res = await call(`/api/keys?id=${id}`, {
      method: "DELETE",
      headers: owner,
    })
    expect(res.status).toBe(204)
    expect(await bucket().head(`${R2_KEYS.apiKeys}${id}.json`)).toBeNull()
    expect(
      (
        await call("/api/list?path=", {
          headers: { Authorization: `Bearer ${key}` },
        })
      ).status
    ).toBe(401)
    expect(
      (await call("/api/keys", { method: "DELETE", headers: owner })).status
    ).toBe(400)
  })

  it("works with a web session (CSRF-checked)", async () => {
    const cookie = await login()
    const res = await call("/api/keys", {
      method: "POST",
      json: { name: "web" },
      cookie,
      headers: { Origin: ORIGIN },
    })
    expect(res.status).toBe(200)
  })
})

describe("/api/keys v2 fields", () => {
  useFreshState()

  it("creates device tokens with webdav scope, read-only and root", async () => {
    const res = await call("/api/keys", {
      method: "POST",
      json: {
        name: "iPhone",
        kind: "device",
        readOnly: true,
        root: "/Photos/2024/",
      },
      headers: owner,
    })
    const body = (await res.json()) as CreateTokenResponse
    expect(body).toMatchObject({
      kind: "device",
      scopes: ["webdav"],
      readOnly: true,
      root: "Photos/2024",
    })
  })

  it("validates scopes, kind and root", async () => {
    for (const payload of [
      { name: "x", scopes: ["root"] },
      { name: "x", scopes: [] },
      { name: "x", kind: "robot" },
      { name: "x", root: "a/../b" },
      { name: "x", root: "_$flaredrive$/apikeys" },
    ]) {
      expect(
        (
          await call("/api/keys", {
            method: "POST",
            json: payload,
            headers: owner,
          })
        ).status
      ).toBe(400)
    }
  })
})

describe("token bookkeeping", () => {
  useFreshState()

  it("legacy records keep working without migration", async () => {
    await seedLegacyToken("fd_test_key_1234567890")
    const res = await call("/api/list?path=", {
      headers: { "X-Api-Key": "fd_test_key_1234567890" },
    })
    expect(res.status).toBe(200)
  })

  it("lastUsedAt never resurrects a revoked token", async () => {
    const { id, key } = await createToken({ name: "ephemeral" })
    const loaded = (await findToken(bucket(), key))!
    await call(`/api/keys?id=${id}`, { method: "DELETE", headers: owner })
    await touchLastUsed(bucket(), loaded)
    expect(await bucket().head(`${R2_KEYS.apiKeys}${id}.json`)).toBeNull()
  })

  it("records lastUsedAt at most hourly", async () => {
    const { id, key } = await createToken({ name: "used" })
    await call("/api/list?path=", {
      headers: { Authorization: `Bearer ${key}` },
    })
    // written in waitUntil, after the response
    let first: { lastUsedAt: string | null } = { lastUsedAt: null }
    for (let attempt = 0; attempt < 50 && !first.lastUsedAt; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 20))
      first = await (await bucket().get(`${R2_KEYS.apiKeys}${id}.json`))!.json<{
        lastUsedAt: string | null
      }>()
    }
    expect(first.lastUsedAt).not.toBeNull()
    clearAllCaches()
    await call("/api/list?path=", {
      headers: { Authorization: `Bearer ${key}` },
    })
    const second = await (await bucket().get(
      `${R2_KEYS.apiKeys}${id}.json`
    ))!.json<{ lastUsedAt: string | null }>()
    expect(second.lastUsedAt).toBe(first.lastUsedAt)
  })
})
