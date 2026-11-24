import { describe, expect, it } from "vitest"

import {
  generateExtractCode,
  resolveExpiryHours,
  timeLeft,
  validateExtractCode,
} from "./expiry"

describe("resolveExpiryHours", () => {
  it("maps presets", () => {
    expect(resolveExpiryHours("1h", "", "hours")).toBe(1)
    expect(resolveExpiryHours("1d", "", "hours")).toBe(24)
    expect(resolveExpiryHours("7d", "", "hours")).toBe(168)
    expect(resolveExpiryHours("30d", "", "hours")).toBe(720)
    expect(resolveExpiryHours("never", "", "hours")).toBeNull()
  })
  it("reads custom durations in hours or days, fractions allowed", () => {
    expect(resolveExpiryHours("custom", "36", "hours")).toBe(36)
    expect(resolveExpiryHours("custom", "2", "days")).toBe(48)
    expect(resolveExpiryHours("custom", "0.5", "hours")).toBe(0.5)
  })
  it("rejects empty, non-positive, NaN and over-long custom durations", () => {
    for (const bad of ["", "  ", "0", "-3", "abc"])
      expect(resolveExpiryHours("custom", bad, "hours")).toBe("invalid")
    expect(resolveExpiryHours("custom", "99999999", "hours")).toBe("invalid")
    expect(resolveExpiryHours("custom", "4000", "days")).toBe("invalid")
  })
})

describe("extract codes", () => {
  it("generates codes of the requested length without look-alikes", () => {
    for (let i = 0; i < 50; i++) {
      const code = generateExtractCode(8)
      expect(code).toHaveLength(8)
      expect(code).toMatch(/^[a-km-zA-HJ-NP-Z2-9]+$/)
    }
    expect(generateExtractCode(1)).toHaveLength(4)
    expect(generateExtractCode(99)).toHaveLength(32)
  })
  it("validates the 4–32 range; empty means no code", () => {
    expect(validateExtractCode("")).toBeNull()
    expect(validateExtractCode("abc")).toBe("short")
    expect(validateExtractCode("abcd")).toBeNull()
    expect(validateExtractCode("x".repeat(33))).toBe("long")
  })
})

describe("timeLeft", () => {
  const now = Date.parse("2026-11-24T12:00:00Z")
  const at = (ms: number) => new Date(now + ms).toISOString()
  it("handles never and expired", () => {
    expect(timeLeft(null, now)).toEqual({ state: "never" })
    expect(timeLeft(at(-1), now)).toEqual({ state: "expired" })
    expect(timeLeft(at(0), now)).toEqual({ state: "expired" })
  })
  it("rounds up to minutes, hours and days; flags the last day as urgent", () => {
    expect(timeLeft(at(30_000), now)).toMatchObject({
      unit: "minutes",
      count: 1,
      urgent: true,
    })
    expect(timeLeft(at(90 * 60_000), now)).toMatchObject({
      unit: "hours",
      count: 2,
      urgent: true,
    })
    expect(timeLeft(at(3 * 86_400_000 + 1), now)).toMatchObject({
      unit: "days",
      count: 4,
      urgent: false,
    })
  })
})
