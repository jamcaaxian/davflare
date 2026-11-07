import * as React from "react"

import { ComingSoonDialog } from "@/components/coming-soon-dialog"
import { createDialogStore } from "@/lib/dialog-store"
import { translate } from "@/lib/i18n"

/**
 * Quick paste — public surface (a .txt in `folder` + a share link; no new endpoint).
 * TODO(wave2:shares): the real dialog.
 */

export interface PasteDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Folder the .txt is written to ("" = root). */
  folder: string
}

export const pasteDialog = createDialogStore<{ folder: string }>()

export function openPasteDialog(folder: string): void {
  pasteDialog.open({ folder })
}

export function PasteDialog({ open, onOpenChange }: PasteDialogProps) {
  return React.createElement(ComingSoonDialog, {
    open,
    onOpenChange,
    title: translate("paste.title"),
    description: translate("paste.description"),
  })
}

export function PasteHost() {
  const { payload, isOpen } = pasteDialog.use()
  if (!payload) return null
  return React.createElement(PasteDialog, {
    open: isOpen,
    onOpenChange: (open: boolean) => (open ? pasteDialog.open(payload) : pasteDialog.close()),
    folder: payload.folder,
  })
}
