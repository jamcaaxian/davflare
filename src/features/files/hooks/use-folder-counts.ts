import { useQuery } from "@tanstack/react-query"

import { filesApi } from "@/lib/api"

/** `/api/counts` takes up to 100 paths per call; very large folders only count the first few. */
const BATCH = 100
const MAX_FOLDERS = 300

/**
 * Direct child counts for the subfolders of `folder` (owner-only endpoint; failures just leave the
 * counts out). Invalidated with the `["counts"]` prefix after every write.
 */
export function useFolderCounts(folder: string, subfolders: readonly string[], enabled: boolean) {
  const keys = subfolders.slice(0, MAX_FOLDERS)
  return useQuery({
    queryKey: ["counts", folder, keys.length, keys[0] ?? "", keys[keys.length - 1] ?? ""],
    queryFn: async () => {
      const counts: Record<string, number> = {}
      for (let i = 0; i < keys.length; i += BATCH) {
        Object.assign(counts, (await filesApi.counts(keys.slice(i, i + BATCH))).counts)
      }
      return counts
    },
    enabled: enabled && keys.length > 0,
    staleTime: 60_000,
    retry: false,
  })
}
