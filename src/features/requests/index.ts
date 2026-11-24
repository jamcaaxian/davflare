import * as React from "react"

import { createDialogStore } from "@/lib/dialog-store"

import { CollectDialog } from "./components/CollectDialog"

/**
 * File requests (collect links) — public surface. Contract: shared/api/collect.ts,
 * docs/API.md "File request links".
 */
export {
  CollectDialog,
  type CollectDialogProps,
} from "./components/CollectDialog"

export const collectDialog = createDialogStore<{ folder: string }>()

export function openCollectDialog(folder: string): void {
  collectDialog.open({ folder })
}

/** Mounted once by the shell. */
export function RequestsHost() {
  const { payload, isOpen } = collectDialog.use()
  if (!payload) return null
  return React.createElement(CollectDialog, {
    open: isOpen,
    onOpenChange: (open: boolean) =>
      open ? collectDialog.open(payload) : collectDialog.close(),
    folder: payload.folder,
  })
}
