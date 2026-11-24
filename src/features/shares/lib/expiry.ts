import {
  SHARE_CODE_MAX,
  SHARE_CODE_MIN,
  SHARE_MAX_EXPIRY_HOURS,
} from "@shared/api"

export type ExpiryPreset = "1h" | "1d" | "7d" | "30d" | "never" | "custom"
export type DurationUnit = "hours" | "days"

export const EXPIRY_PRESETS: readonly ExpiryPreset[] = [
  "1h",
  "1d",
  "7d",
  "30d",
  "never",
  "custom",
]

const PRESET_HOURS: Record<Exclude<ExpiryPreset, "custom">, number | null> = {
  "1h": 1,
  "1d": 24,
  "7d": 24 * 7,
  "30d": 24 * 30,
  never: null,
}

/**
 * Hours until expiry for the chosen preset: a number, `null` for "never", or `"invalid"` when a
 * custom duration is empty, not positive or longer than the server accepts.
 */
export function resolveExpiryHours(
  preset: ExpiryPreset,
  amount: string,
  unit: DurationUnit
): number | null | "invalid" {
  if (preset !== "custom") return PRESET_HOURS[preset]
  const value = Number(amount.trim())
  if (!amount.trim() || !Number.isFinite(value) || value <= 0) return "invalid"
  const hours = unit === "days" ? value * 24 : value
  return hours > SHARE_MAX_EXPIRY_HOURS ? "invalid" : hours
}

/** Characters without look-alikes (no 0/O, 1/l/I). */
const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"

/** A random extract code from the Web Crypto generator (rejection sampling, so no modulo bias). */
export function generateExtractCode(length = 6): string {
  const size = Math.min(Math.max(length, SHARE_CODE_MIN), SHARE_CODE_MAX)
  const limit = 256 - (256 % CODE_ALPHABET.length)
  let out = ""
  while (out.length < size) {
    const bytes = crypto.getRandomValues(new Uint8Array(size * 2))
    for (const byte of bytes) {
      if (byte >= limit) continue
      out += CODE_ALPHABET[byte % CODE_ALPHABET.length]
      if (out.length === size) break
    }
  }
  return out
}

/** `null` = fine (empty means "no code"); otherwise why it can't be used. */
export function validateExtractCode(code: string): "short" | "long" | null {
  const trimmed = code.trim()
  if (trimmed === "") return null
  if (trimmed.length < SHARE_CODE_MIN) return "short"
  if (trimmed.length > SHARE_CODE_MAX) return "long"
  return null
}

export type TimeLeft =
  | { state: "never" }
  | { state: "expired" }
  | {
      state: "active"
      unit: "minutes" | "hours" | "days"
      count: number
      urgent: boolean
    }

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** Coarse countdown ("3 days", "5 hours", "12 minutes"), rounded up so it never shows 0. */
export function timeLeft(expiresAt: string | null, now = Date.now()): TimeLeft {
  if (expiresAt === null) return { state: "never" }
  const ms = Date.parse(expiresAt) - now
  if (!Number.isFinite(ms) || ms <= 0) return { state: "expired" }
  const urgent = ms < DAY
  if (ms < HOUR)
    return {
      state: "active",
      unit: "minutes",
      count: Math.max(1, Math.ceil(ms / MINUTE)),
      urgent,
    }
  if (ms < DAY)
    return {
      state: "active",
      unit: "hours",
      count: Math.ceil(ms / HOUR),
      urgent,
    }
  return {
    state: "active",
    unit: "days",
    count: Math.ceil(ms / DAY),
    urgent: false,
  }
}
