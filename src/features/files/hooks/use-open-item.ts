import * as React from "react"
import { useNavigate } from "@tanstack/react-router"
import type { ListItem } from "@shared/api"

import { openPreview } from "@/features/media"

/**
 * What "open" means for an item: folders navigate, files open the preview with their siblings.
 * TODO(wave2:files): selection-aware interactions (click selects, double-click / Enter opens).
 */
export function useOpenItem(folder: string, siblings: readonly ListItem[]) {
  const navigate = useNavigate()
  return React.useCallback(
    (item: ListItem, origin?: HTMLElement | null) => {
      if (item.isDir) {
        void navigate({ to: "/files/$", params: { _splat: item.key } })
        return
      }
      openPreview({
        item,
        items: siblings.filter((candidate) => !candidate.isDir),
        folder,
        origin,
      })
    },
    [folder, navigate, siblings]
  )
}
