import * as React from "react"
import type { ListItem } from "@shared/api"

import { useQueryClient } from "@tanstack/react-query"

import { createDialogStore } from "@/lib/dialog-store"

import { bindSharesClient } from "./api"
import { ShareDialog } from "./components/ShareDialog"

/**
 * Shares feature — public surface. Contract: shared/api/shares.ts, docs/API.md "Shares".
 * `openShareDialog(item)` is what the file browser, the lightbox and the "Share" action call;
 * the link pieces (QR code, link panel, expiry badge, clipboard) are reused by requests and paste.
 */

export { ShareDialog, type ShareDialogProps } from "./components/ShareDialog"
export { ChoiceChips } from "./components/ChoiceChips"
export { ExpiryBadge } from "./components/ExpiryBadge"
export { ShareLinkPanel } from "./components/ShareLinkPanel"
export { QrPopover } from "./components/QrPopover"
export { QrCode } from "./components/QrCode"
export {
  generateExtractCode,
  resolveExpiryHours,
  validateExtractCode,
  type ExpiryPreset,
} from "./lib/expiry"
export { useNow } from "./hooks/use-now"
export { copyText } from "./lib/clipboard"
export {
  sharesApi,
  sharesQueryKey,
  sharesQueryOptions,
  useCreateShare,
} from "./api"

export const shareDialog = createDialogStore<ListItem>()

export function openShareDialog(target: ListItem): void {
  shareDialog.open(target)
}

/** Mounted once by the shell. */
export function SharesHost() {
  bindSharesClient(useQueryClient())
  const { payload, isOpen } = shareDialog.use()
  if (!payload) return null
  return React.createElement(ShareDialog, {
    open: isOpen,
    onOpenChange: (open: boolean) =>
      open ? shareDialog.open(payload) : shareDialog.close(),
    target: payload,
  })
}
