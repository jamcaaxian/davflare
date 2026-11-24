import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import type { SiteKind } from "@shared/api"

import { sitesApi } from "../api"
import {
  normalizeSlug,
  slugConflict,
  slugProblem,
  type SlugConflict,
  type SlugProblem,
} from "../lib/slug"

export const SLUG_CHECK_DEBOUNCE_MS = 400

export type SlugStatus =
  | { state: "problem"; problem: SlugProblem }
  | { state: "checking" }
  | { state: "free" }
  | { state: "conflict"; conflict: SlugConflict }
  /** The pre-flight request failed; the publish itself will report the real error. */
  | { state: "unknown" }

function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = React.useState(value)
  React.useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return debounced
}

/**
 * Live address check for a publish form: format first (instant), then `?check=` after the user
 * stops typing, turned into "free" or what publishing would replace.
 */
export function useSlugCheck(
  rawSlug: string,
  options: { kind: SiteKind; source: string | null; enabled?: boolean }
): SlugStatus {
  const slug = normalizeSlug(rawSlug)
  const problem = slugProblem(slug)
  const settled = useDebounced(slug, SLUG_CHECK_DEBOUNCE_MS)
  const query = useQuery({
    queryKey: ["sites", "check", settled],
    queryFn: ({ signal }) => sitesApi.check(settled, signal),
    enabled:
      (options.enabled ?? true) &&
      !problem &&
      settled === slug &&
      slugProblem(settled) === null,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  })

  if (problem) return { state: "problem", problem }
  if (settled !== slug || query.isPending)
    return query.isError && settled === slug
      ? { state: "unknown" }
      : { state: "checking" }
  if (query.isError) return { state: "unknown" }
  const conflict = slugConflict(query.data, options.kind, options.source)
  return conflict ? { state: "conflict", conflict } : { state: "free" }
}

/** Whether the publish button may proceed: the address is legal and the check is not mid-flight. */
export function slugReady(status: SlugStatus): boolean {
  return (
    status.state === "free" ||
    status.state === "conflict" ||
    status.state === "unknown"
  )
}
