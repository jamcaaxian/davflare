import { describe, expect, it, vi } from "vitest"
import { TtlCache } from "./cache"

describe("TtlCache.getOrLoad", () => {
  it("does not share a pending load between callers", async () => {
    const cache = new TtlCache<string, number>(60_000)
    const load = vi.fn(async () => 7)
    const [a, b] = await Promise.all([
      cache.getOrLoad("k", load),
      cache.getOrLoad("k", load),
    ])
    expect([a, b]).toEqual([7, 7])
    // Each caller loads with its own I/O: a load owned by a cancelled request must not fail the other.
    expect(load).toHaveBeenCalledTimes(2)
    expect(await cache.getOrLoad("k", load)).toBe(7)
    expect(load).toHaveBeenCalledTimes(2)
  })

  it("one caller's failure does not affect a concurrent caller and is never cached", async () => {
    const cache = new TtlCache<string, number>(60_000)
    const failing = cache.getOrLoad("k", async () => {
      throw new Error("request cancelled")
    })
    const healthy = cache.getOrLoad("k", async () => 3)
    await expect(failing).rejects.toThrow("request cancelled")
    expect(await healthy).toBe(3)
    expect(cache.get("k")).toBe(3)
  })

  it("expires entries after the TTL", async () => {
    vi.useFakeTimers()
    try {
      const cache = new TtlCache<string, number>(1_000)
      await cache.getOrLoad("k", async () => 1)
      vi.advanceTimersByTime(1_001)
      expect(cache.get("k")).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })
})
