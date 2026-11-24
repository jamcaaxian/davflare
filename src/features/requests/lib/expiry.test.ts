import { describe, expect, it } from "vitest"

import { resolveCollectHours } from "./expiry"

describe("resolveCollectHours", () => {
  it("maps presets and caps 7 days at 168 h", () => {
    expect(resolveCollectHours("1h", "")).toBe(1)
    expect(resolveCollectHours("3d", "")).toBe(72)
    expect(resolveCollectHours("7d", "")).toBe(168)
  })
  it("accepts custom hours up to 168 and rejects the rest", () => {
    expect(resolveCollectHours("custom", "36")).toBe(36)
    expect(resolveCollectHours("custom", "168")).toBe(168)
    for (const bad of ["", "0", "-1", "169", "abc"])
      expect(resolveCollectHours("custom", bad)).toBe("invalid")
  })
})
