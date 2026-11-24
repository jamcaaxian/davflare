import { COLLECT_MAX_EXPIRY_HOURS } from "@shared/api"

export type CollectPreset = "1h" | "1d" | "3d" | "7d" | "custom"

const PRESET_HOURS = {
  "1h": 1,
  "1d": 24,
  "3d": 72,
  "7d": COLLECT_MAX_EXPIRY_HOURS,
} as const

/** Hours for the chosen preset, or `"invalid"` for a custom value outside (0, 168]. */
export function resolveCollectHours(
  preset: CollectPreset,
  custom: string
): number | "invalid" {
  if (preset !== "custom") return PRESET_HOURS[preset]
  const value = Number(custom.trim())
  if (
    !custom.trim() ||
    !Number.isFinite(value) ||
    value <= 0 ||
    value > COLLECT_MAX_EXPIRY_HOURS
  )
    return "invalid"
  return value
}
