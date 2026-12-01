/**
 * Integration-test helpers for the worker project (runs inside workerd via @cloudflare/vitest-plugin).
 *
 *   import { call, ownerBasic, login, seedLegacyToken, useFreshState } from "../test/helpers"
 *   useFreshState()                       // clear isolate caches before every test
 *   const res = await call("/api/list?path=", { headers: { Authorization: ownerBasic() } })
 *
 * Owner credentials come from vitest.config.ts (`admin` / `test-password`). Requests go through
 * the real entry (worker/index.ts) with `SELF.fetch`, so host dispatch and middleware are covered.
 */
import { SELF } from "cloudflare:test"
import { env } from "cloudflare:workers"
import { beforeEach } from "vitest"
import { R2_KEYS } from "@shared/constants"
import { clearAllCaches } from "../core/cache"
import { sha256Hex, utf8ToBase64 } from "../core/security"
import { directoryMarkerOptions } from "../core/storage"
import { edgeCacheKey } from "../routes/thumbs"
import type { StoredToken } from "../core/auth/tokens"

export const ORIGIN = "https://drive.test"
export const OWNER = { username: "admin", password: "test-password" }

/**
 * Storage is isolated per test FILE but shared between tests in a file, and isolate caches persist
 * across tests: wipe both before every test.
 */
export function useFreshState(): void {
  beforeEach(async () => {
    clearAllCaches()
    await wipeBucket()
  })
}

export async function wipeBucket(): Promise<void> {
  let cursor: string | undefined
  do {
    const listing = await env.BUCKET.list({ cursor })
    // Thumbnails read during a test sit in the colo cache, which outlives the bucket: drop them too.
    for (const { key } of listing.objects) {
      const match = key.startsWith(R2_KEYS.thumbsV2)
        ? /^([^/]+)\/(grid|view)\.webp$/.exec(
            key.slice(R2_KEYS.thumbsV2.length)
          )
        : null
      if (match)
        await caches.default.delete(
          edgeCacheKey(ORIGIN, match[1]!, match[2] as "grid" | "view")
        )
    }
    if (listing.objects.length > 0)
      await env.BUCKET.delete(listing.objects.map((object) => object.key))
    cursor = listing.truncated ? listing.cursor : undefined
  } while (cursor)
}

export function basicHeader(username: string, password: string): string {
  return `Basic ${utf8ToBase64(`${username}:${password}`)}`
}

export function ownerBasic(): string {
  return basicHeader(OWNER.username, OWNER.password)
}

/** A unique client IP so edge rate limits never leak between tests. */
export function freshIp(): string {
  const n = () => Math.floor(Math.random() * 250) + 1
  return `10.${n()}.${n()}.${n()}`
}

export interface CallInit extends RequestInit {
  /** JSON body (sets Content-Type). */
  json?: unknown
  /** Cookie header value. */
  cookie?: string
}

/** Fetch through the worker entry. Relative paths resolve against ORIGIN. */
export function call(path: string, init: CallInit = {}): Promise<Response> {
  const { json, cookie, ...rest } = init
  const headers = new Headers(rest.headers)
  if (json !== undefined) {
    headers.set("Content-Type", "application/json")
    rest.body = JSON.stringify(json)
  }
  if (cookie) headers.set("Cookie", cookie)
  if (!headers.has("CF-Connecting-IP"))
    headers.set("CF-Connecting-IP", freshIp())
  const url = path.startsWith("http") ? path : `${ORIGIN}${path}`
  return SELF.fetch(url, { ...rest, headers })
}

/** Sign in as the owner; returns the `Cookie` header value for later requests. */
export async function login(origin = ORIGIN): Promise<string> {
  const res = await call(`${origin}/api/auth/login`, {
    method: "POST",
    json: OWNER,
    headers: { Origin: origin },
  })
  if (res.status !== 200)
    throw new Error(`login failed: ${res.status} ${await res.text()}`)
  const setCookie = res.headers.get("Set-Cookie") ?? ""
  return setCookie.split(";")[0]!
}

/** Write a token record exactly like the legacy implementation did (no index entry, no scopes). */
export async function seedLegacyToken(
  rawKey: string,
  extra: Partial<StoredToken> = {}
): Promise<StoredToken> {
  const id = extra.id ?? crypto.randomUUID().replace(/-/g, "")
  const record: StoredToken = {
    id,
    name: "legacy",
    prefix: rawKey.slice(0, 8),
    keyHash: await sha256Hex(rawKey),
    createdAt: "2026-01-01T00:00:00.000Z",
    expiresAt: null,
    ...extra,
  }
  await env.BUCKET.put(`${R2_KEYS.apiKeys}${id}.json`, JSON.stringify(record), {
    httpMetadata: { contentType: "application/json" },
  })
  return record
}

/** Create a token through the API (owner Basic). */
export async function createToken(
  body: Record<string, unknown>
): Promise<{ id: string; key: string }> {
  const res = await call("/api/keys", {
    method: "POST",
    json: body,
    headers: { Authorization: ownerBasic() },
  })
  if (res.status !== 200)
    throw new Error(`createToken failed: ${res.status} ${await res.text()}`)
  return (await res.json()) as { id: string; key: string }
}

export async function putFile(
  key: string,
  body: string | Uint8Array = "x",
  options: R2PutOptions = {}
) {
  return env.BUCKET.put(key, body, {
    httpMetadata: { contentType: "text/plain" },
    ...options,
  })
}

export async function putDir(key: string) {
  return env.BUCKET.put(key, new Uint8Array(), directoryMarkerOptions())
}

export function bucket(): R2Bucket {
  return env.BUCKET
}
