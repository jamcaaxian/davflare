import * as React from "react"

import { createDialogStore } from "@/lib/dialog-store"

import { PasteDialog } from "./components/PasteDialog"

/**
 * Quick paste — public surface: text → a new .txt in `folder` (PUT with If-None-Match: *) → a share
 * link. No endpoint of its own.
 */
export { PasteDialog, type PasteDialogProps } from "./components/PasteDialog"

export const pasteDialog = createDialogStore<{ folder: string }>()

export function openPasteDialog(folder: string): void {
  pasteDialog.open({ folder })
}

/** Mounted once by the shell. */
export function PasteHost() {
  const { payload, isOpen } = pasteDialog.use()
  if (!payload) return null
  return React.createElement(PasteDialog, {
    open: isOpen,
    onOpenChange: (open: boolean) =>
      open ? pasteDialog.open(payload) : pasteDialog.close(),
    folder: payload.folder,
  })
}
