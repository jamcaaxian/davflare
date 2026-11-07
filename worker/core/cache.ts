/**
 * Isolate-local TTL caches. Workers reuse isolates across requests, so these save R2 reads for
 * hot lookups (flags, sessions, tokens, hostnames). They are best-effort: other isolates may
 * keep a stale value for up to the TTL, which every caller must tolerate.
 */

const registry = new Set<TtlCache<unknown, unknown>>()

export class TtlCache<K, V> {
  private readonly entries = new Map<K, { value: V; expires: number }>()
  private readonly inflight = new Map<K, Promise<V>>()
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
    this.inflight.delete(key)
  }

  clear(): void {
    this.entries.clear()
    this.inflight.clear()
  }

  /** Return the cached value or load it once (concurrent callers share the same promise). */
  async getOrLoad(key: K, load: () => Promise<V>, ttlMs = this.ttlMs): Promise<V> {
    const cached = this.get(key)
    if (cached !== undefined) return cached
    const pending = this.inflight.get(key)
    if (pending) return pending
    const promise = load().then(
      (value) => {
        this.inflight.delete(key)
        this.set(key, value, ttlMs)
        return value
      },
      (error: unknown) => {
        this.inflight.delete(key)
        throw error
      }
    )
    this.inflight.set(key, promise)
    return promise
  }
}

/** Tests call this between cases; production code never needs it. */
export function clearAllCaches(): void {
  for (const cache of registry) cache.clear()
}
