/**
 * Isolate-local TTL caches. Workers reuse isolates across requests, so these save R2 reads for
 * hot lookups (flags, sessions, tokens, hostnames). They are best-effort: other isolates may
 * keep a stale value for up to the TTL, which every caller must tolerate.
 */

const registry = new Set<TtlCache<unknown, unknown>>()

export class TtlCache<K, V> {
  private readonly entries = new Map<K, { value: V; expires: number }>()
  private readonly ttlMs: number
  private readonly maxEntries: number

  constructor(ttlMs: number, maxEntries = 1000) {
    this.ttlMs = ttlMs
    this.maxEntries = maxEntries
    registry.add(this as TtlCache<unknown, unknown>)
  }

  get(key: K): V | undefined {
    const entry = this.entries.get(key)
    if (!entry) return undefined
    if (entry.expires <= Date.now()) {
      this.entries.delete(key)
      return undefined
    }
    return entry.value
  }

  has(key: K): boolean {
    return this.get(key) !== undefined
  }

  set(key: K, value: V, ttlMs = this.ttlMs): void {
    if (this.entries.size >= this.maxEntries && !this.entries.has(key)) {
      // Drop the oldest insertion (Map preserves insertion order).
      const oldest = this.entries.keys().next()
      if (!oldest.done) this.entries.delete(oldest.value)
    }
    this.entries.set(key, { value, expires: Date.now() + ttlMs })
  }

  delete(key: K): void {
    this.entries.delete(key)
  }

  clear(): void {
    this.entries.clear()
  }

  /**
   * Return the cached value or load it. Pending loads are deliberately NOT shared between callers:
   * in Workers each request owns its I/O, so a load started by one request fails when that request
   * is cancelled (a navigation aborting its fetches). Sharing the promise turned one aborted page
   * load into 500s for every concurrent request. A few duplicate reads on a cold miss are cheaper.
   * Failed loads are never cached.
   */
  async getOrLoad(
    key: K,
    load: () => Promise<V>,
    ttlMs = this.ttlMs
  ): Promise<V> {
    const cached = this.get(key)
    if (cached !== undefined) return cached
    const value = await load()
    this.set(key, value, ttlMs)
    return value
  }
}

/** Tests call this between cases; production code never needs it. */
export function clearAllCaches(): void {
  for (const cache of registry) cache.clear()
}
