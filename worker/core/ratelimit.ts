/**
 * Edge rate limiting through the Workers Rate Limiting binding (wrangler.jsonc `ratelimits`).
 * Missing bindings or limiter failures never block a request (fail open): the limiter is a
 * brute-force speed bump, not an authorisation control.
 */

export function clientIp(request: Request): string {
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    request.headers.get("X-Real-IP") ||
    "unknown"
  )
}

/** True when the request may proceed. `key` should combine purpose and client (e.g. `login:1.2.3.4`). */
export async function allowRequest(
  limiter: RateLimit | undefined,
  key: string
): Promise<boolean> {
  if (!limiter) return true
  try {
    const { success } = await limiter.limit({ key })
    return success
  } catch {
    return true
  }
}
