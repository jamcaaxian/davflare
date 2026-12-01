/**
 * Site access passwords (HTTP Basic, any username).
 *
 * New hashes are salted PBKDF2-SHA256 (`pbkdf2-sha256$<iterations>$<salt b64url>$<hash b64url>`);
 * legacy unsalted SHA-256 hex hashes keep verifying (zero migration). A successful check is cached
 * per isolate so a page with 50 assets does not run PBKDF2 50 times; failed attempts are rate
 * limited per client and site.
 */
import { parseBasicAuth } from "../../core/auth/basic"
import { TtlCache } from "../../core/cache"
import { allowRequest, clientIp } from "../../core/ratelimit"
import {
  base64UrlDecode,
  base64UrlEncode,
  sha256Hex,
  timingSafeEqualBytes,
  timingSafeEqualHex,
} from "../../core/security"
import type { Env } from "../../env"

const ITERATIONS = 100_000 // Workers' PBKDF2 maximum
const PREFIX = "pbkdf2-sha256$"

async function derive(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  )
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    256
  )
  return new Uint8Array(bits)
}

export async function hashSitePassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const hash = await derive(password, salt, ITERATIONS)
  return `${PREFIX}${ITERATIONS}$${base64UrlEncode(salt)}$${base64UrlEncode(hash)}`
}

export async function verifySitePassword(
  password: string,
  stored: string
): Promise<boolean> {
  if (/^[0-9a-f]{64}$/i.test(stored)) {
    return timingSafeEqualHex(await sha256Hex(password), stored.toLowerCase())
  }
  if (!stored.startsWith(PREFIX)) return false
  const [iterationsRaw, saltRaw, hashRaw] = stored
    .slice(PREFIX.length)
    .split("$")
  const iterations = Number(iterationsRaw)
  if (
    !Number.isSafeInteger(iterations) ||
    iterations < 1 ||
    iterations > ITERATIONS ||
    !saltRaw ||
    !hashRaw
  )
    return false
  try {
    const expected = base64UrlDecode(hashRaw)
    const actual = await derive(password, base64UrlDecode(saltRaw), iterations)
    return timingSafeEqualBytes(actual, expected)
  } catch {
    return false
  }
}

/** sha256(stored ‖ password) → verdict. Only successes are cached long; failures briefly. */
const verdicts = new TtlCache<string, boolean>(5 * 60_000, 2000)

export type PasswordGate = "ok" | "denied" | "limited"

export async function checkSitePassword(
  request: Request,
  env: Env,
  slug: string,
  stored: string
): Promise<PasswordGate> {
  const credentials = parseBasicAuth(request.headers.get("Authorization"))
  if (!credentials?.password) return "denied"
  const cacheKey = await sha256Hex(`${stored}\u0000${credentials.password}`)
  const cached = verdicts.get(cacheKey)
  if (cached !== undefined) return cached ? "ok" : "denied"
  if (
    !(await allowRequest(
      env.PUBLIC_LIMITER,
      `site-password:${slug}:${clientIp(request)}`
    ))
  )
    return "limited"
  const ok = await verifySitePassword(credentials.password, stored)
  verdicts.set(cacheKey, ok, ok ? undefined : 10_000)
  return ok ? "ok" : "denied"
}
