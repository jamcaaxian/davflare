import * as React from "react"
import type { ListItem } from "@shared/api"

import { ComingSoonDialog } from "@/components/coming-soon-dialog"
import { createDialogStore } from "@/lib/dialog-store"
import { translate } from "@/lib/i18n"

/**
 * Shares feature — public surface.
 * TODO(wave2:shares): share dialog (expiry, extract code, QR, copy), shares page, landing page
 * polish. Contract: shared/api/shares.ts (added by the backend slice), docs/API.md "Shares".
 */

export interface ShareDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** File or folder to share. */
  target: ListItem
}

export const shareDialog = createDialogStore<ListItem>()

export function openShareDialog(target: ListItem): void {
  shareDialog.open(target)
}

export function ShareDialog({ open, onOpenChange, target }: ShareDialogProps) {
  // TODO(wave2:shares): the real dialog.
  return React.createElement(ComingSoonDialog, {
    open,
    onOpenChange,
    title: `${translate("shares.share")} · ${target.name}`,
  })
}

/** Mounted once by the shell. */
export function SharesHost() {
  const { payload, isOpen } = shareDialog.use()
  if (!payload) return null
  return React.createElement(ShareDialog, {
    open: isOpen,
    onOpenChange: (open: boolean) => (open ? shareDialog.open(payload) : shareDialog.close()),
    target: payload,
  })
}
