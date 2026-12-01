import type { Env } from "../../env"
import { safeEqual, utf8FromBase64 } from "../security"

export interface BasicCredentials {
  username: string
  password: string
}

/** Parse `Authorization: Basic …` (UTF-8 safe). `null` for other schemes or malformed values. */
export function parseBasicAuth(
  authorization: string | null | undefined
): BasicCredentials | null {
  const match = /^Basic\s+(.+)$/i.exec((authorization ?? "").trim())
  if (!match) return null
  try {
    const decoded = utf8FromBase64(match[1]!.trim())
    const colon = decoded.indexOf(":")
    if (colon < 0) return null
    return {
      username: decoded.slice(0, colon),
      password: decoded.slice(colon + 1),
    }
  } catch {
    return null
  }
}

/** Owner credentials come only from env. Empty configuration fails closed. Constant time. */
export async function isOwnerCredentials(
  env: Env,
  credentials: BasicCredentials
): Promise<boolean> {
  const username = env.WEBDAV_USERNAME ?? ""
  const password = env.WEBDAV_PASSWORD ?? ""
  if (!username || !password) return false
  const [userOk, passOk] = await Promise.all([
    safeEqual(credentials.username, username),
    safeEqual(credentials.password, password),
  ])
  return userOk && passOk
}

/** Raw token from `X-Api-Key` or `Authorization: Bearer` (legacy order). */
export function extractBearerToken(request: Request): string {
  const header = (request.headers.get("X-Api-Key") ?? "").trim()
  if (header) return header
  const authorization = request.headers.get("Authorization") ?? ""
  return /^Bearer\s+/i.test(authorization)
    ? authorization.replace(/^Bearer\s+/i, "").trim()
    : ""
}
