import { queryOptions, useQuery } from "@tanstack/react-query"

import { filesApi } from "@/lib/api"

/** `POST /api/counts` takes at most this many paths per call. */
export const COUNTS_BATCH = 100

type Waiter = {
  resolve: (count: number | null) => void
  reject: (error: unknown) => void
}

/**
 * Collects the folders that ask for a count within one tick (every card that just scrolled into
 * view) and asks the server in batches of ≤ 100, so a screen of folders costs one request.
 */
export function createCountsBatcher(
  fetchCounts: (paths: string[]) => Promise<Record<string, number>>,
  { delay = 16 }: { delay?: number } = {}
) {
  let pending = new Map<string, Waiter[]>()
  let timer: ReturnType<typeof setTimeout> | undefined

  function flush() {
    const batch = pending
    pending = new Map()
    timer = undefined
    const keys = [...batch.keys()]
    for (let i = 0; i < keys.length; i += COUNTS_BATCH) {
      const chunk = keys.slice(i, i + COUNTS_BATCH)
      fetchCounts(chunk).then(
        (counts) => {
          for (const key of chunk)
            for (const waiter of batch.get(key)!)
              waiter.resolve(counts[key] ?? null)
        },
        (error: unknown) => {
          for (const key of chunk)
            for (const waiter of batch.get(key)!) waiter.reject(error)
        }
      )
    }
  }

  return {
    /** Resolves to null when the server skipped the folder (it keeps a placeholder). */
    load(key: string): Promise<number | null> {
      return new Promise((resolve, reject) => {
        const waiters = pending.get(key)
        if (waiters) waiters.push({ resolve, reject })
        else pending.set(key, [{ resolve, reject }])
        timer ??= setTimeout(flush, delay)
      })
    },
  }
}

const batcher = createCountsBatcher(
  async (paths) => (await filesApi.counts(paths)).counts
)

/**
 * Direct child count of one folder, fetched lazily (only folders on screen ask) and cached.
 * Every write invalidates the `["counts"]` prefix (model/operations.ts).
 */
export function folderCountQueryOptions(key: string) {
  return queryOptions({
    queryKey: ["counts", key],
    queryFn: () => batcher.load(key),
    staleTime: 60_000,
    // Owner-only endpoint: a failure just leaves the count out.
    retry: false,
  })
}

export function useFolderCount(
  key: string,
  enabled = true
): number | undefined {
  return (
    useQuery({ ...folderCountQueryOptions(key), enabled }).data ?? undefined
  )
}
