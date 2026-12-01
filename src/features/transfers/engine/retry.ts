/** Retry policy: exponential backoff with jitter, honouring `Retry-After`. */

export interface BackoffOptions {
  baseMs: number
  maxMs: number
  factor: number
  /** ± fraction of the delay spread randomly so parallel clients do not retry in lockstep. */
  jitter: number
}

export const DEFAULT_BACKOFF: BackoffOptions = {
  baseMs: 1000,
  maxMs: 30_000,
  factor: 2,
  jitter: 0.3,
}

/** Total attempts for one request (the first try plus retries). */
export const MAX_ATTEMPTS = 6

/** Server-provided waits are honoured but capped, so a bad header cannot stall a queue for hours. */
const RETRY_AFTER_CAP_MS = 5 * 60_000

/** Delay before retry number `retry` (1 = first retry). */
export function backoffDelay(
  retry: number,
  random: () => number = Math.random,
  options: BackoffOptions = DEFAULT_BACKOFF
): number {
  const exponential = Math.min(
    options.maxMs,
    options.baseMs * options.factor ** Math.max(0, retry - 1)
  )
  const spread = exponential * options.jitter
  return Math.max(0, Math.round(exponential - spread + random() * 2 * spread))
}

/** `Retry-After` as delta-seconds or an HTTP date → milliseconds, or null. */
export function parseRetryAfter(
  value: string | null | undefined,
  now: number = Date.now()
): number | null {
  if (!value) return null
  const trimmed = value.trim()
  if (/^\d+(\.\d+)?$/.test(trimmed))
    return Math.min(Number(trimmed) * 1000, RETRY_AFTER_CAP_MS)
  const date = Date.parse(trimmed)
  if (Number.isNaN(date)) return null
  return Math.max(0, Math.min(date - now, RETRY_AFTER_CAP_MS))
}

/** Network failures, timeouts, throttling and server errors are transient; 4xx are final. */
export function isRetryableStatus(status: number): boolean {
  return (
    status === 0 ||
    status === 408 ||
    status === 425 ||
    status === 429 ||
    status >= 500
  )
}
