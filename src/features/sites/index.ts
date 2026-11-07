import * as React from "react"
import type { ListItem } from "@shared/api"

import { ComingSoonDialog } from "@/components/coming-soon-dialog"
import { createDialogStore } from "@/lib/dialog-store"
import { translate } from "@/lib/i18n"

/**
 * Sites — public surface.
 * TODO(wave2:sites): SitesPage, the publish dialogs and the zip deploy flow.
 * Contract: shared/api/sites.ts (backend slice), docs/sites.md.
 */

/** Everything the legacy UI could publish. */
export type PublishKind =
  | "site"
  | "album"
  | "dir"
  | "docs"
  | "podcast"
  | "downloads"
  | "bookshelf"
  | "nav"

export interface PublishRequest {
  kind: PublishKind
  /** Folder (or selected items) to publish. */
  sources: readonly ListItem[]
  /** Folder the sources live in ("" = root). */
  folder: string
}

export interface PublishDialogProps extends PublishRequest {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export const publishDialog = createDialogStore<PublishRequest>()

export function openPublishDialog(request: PublishRequest): void {
  publishDialog.open(request)
}

export function PublishDialog({ open, onOpenChange }: PublishDialogProps) {
  return React.createElement(ComingSoonDialog, { open, onOpenChange, title: translate("sites.publish") })
}

export function SitesHost() {
  const { payload, isOpen } = publishDialog.use()
  if (!payload) return null
  return React.createElement(PublishDialog, {
    ...payload,
    open: isOpen,
    onOpenChange: (open: boolean) => (open ? publishDialog.open(payload) : publishDialog.close()),
  })
}
