/**
 * HMAC keys derived from the owner credentials: a server-only secret every deploy already has, so
 * no extra secret needs setting up. Changing `WEBDAV_PASSWORD` (or the username) changes every
 * derived key, which revokes whatever was signed with the old one.
 */
import type { Env } from "../../env"

const encoder = new TextEncoder()
// Cache the imported key, never the pending import: a promise created by one request cannot
// settle in another (and is dropped if its request ends first), see core/cache.ts.
const keyCache = new Map<string, CryptoKey>()

/** Whether owner credentials are configured (without them a derived key would be guessable). */
export function hasOwnerCredentials(env: Env): boolean {
  return Boolean(env.WEBDAV_USERNAME && env.WEBDAV_PASSWORD)
}

/** The HMAC-SHA-256 key for `purpose` (a versioned label such as `share-cookie/v2`). */
export async function ownerHmacKey(
  env: Env,
  purpose: string
): Promise<CryptoKey> {
  const material = `davflare/${purpose}\n${env.WEBDAV_USERNAME ?? ""}\n${env.WEBDAV_PASSWORD ?? ""}`
  const cached = keyCache.get(material)
  if (cached) return cached
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(material),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  )
  // A handful of purposes per credential set; old credentials' keys go when the set changes.
  if (keyCache.size >= 8) keyCache.clear()
  keyCache.set(material, key)
  return key
}
