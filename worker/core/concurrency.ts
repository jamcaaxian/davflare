/**
 * Bounded parallelism for bulk R2 work. A Worker may have only six outbound connections waiting
 * for headers at once, and unbounded `Promise.all` over user-controlled lists is how a request
 * gets cancelled halfway through a tree operation.
 */
export const DEFAULT_CONCURRENCY = 6

/** Map with at most `limit` calls in flight; results keep input order. Fails fast on error. */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  let failed = false
  const workers = Array.from(
    { length: Math.max(1, Math.min(limit, items.length)) },
    async () => {
      while (!failed) {
        const index = next++
        if (index >= items.length) return
        try {
          results[index] = await fn(items[index]!, index)
        } catch (error) {
          failed = true
          throw error
        }
      }
    }
  )
  await Promise.all(workers)
  return results
}

/** Like `mapLimit` but for side effects only. */
export async function forEachLimit<T>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<unknown>
): Promise<void> {
  await mapLimit(items, limit, fn)
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size)
    out.push(items.slice(i, i + size))
  return out
}
