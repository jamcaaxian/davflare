import * as React from "react"

import { ComingSoonDialog } from "@/components/coming-soon-dialog"
import { createDialogStore } from "@/lib/dialog-store"
import { translate } from "@/lib/i18n"

/**
 * File requests (collect links) — public surface.
 * TODO(wave2:shares): CollectDialog + RequestsPage. Contract: shared/api/collect.ts (backend slice),
 * docs/API.md "File request links".
 */

export interface CollectDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Destination folder key ("" = root). */
  folder: string
}

export const collectDialog = createDialogStore<{ folder: string }>()

export function openCollectDialog(folder: string): void {
  collectDialog.open({ folder })
}

export function CollectDialog({ open, onOpenChange }: CollectDialogProps) {
  return React.createElement(ComingSoonDialog, { open, onOpenChange, title: translate("requests.create") })
}

export function RequestsHost() {
  const { payload, isOpen } = collectDialog.use()
  if (!payload) return null
  return React.createElement(CollectDialog, {
    open: isOpen,
    onOpenChange: (open: boolean) => (open ? collectDialog.open(payload) : collectDialog.close()),
    folder: payload.folder,
  })
}
