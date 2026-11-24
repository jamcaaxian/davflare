import * as React from "react"

import { useFeatureFlags } from "@/lib/config"

/**
 * File-action predicates run outside React, so the shell-mounted host mirrors the `sites` switch
 * here (on until the config says otherwise, like `useFeatureFlags`).
 */
let enabled = true

export function sitesEnabled(): boolean {
  return enabled
}

export function useSyncSitesEnabled(): void {
  const { sites } = useFeatureFlags()
  React.useEffect(() => {
    enabled = sites
  }, [sites])
}
