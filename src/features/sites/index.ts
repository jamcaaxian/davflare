import * as React from "react"
import { useQueryClient } from "@tanstack/react-query"

import { createDialogStore } from "@/lib/dialog-store"

import { bindSitesClient } from "./api"
import type { PublishRequest } from "./components/PublishDialog"
import { useSyncSitesEnabled } from "./lib/enabled"

/**
 * Sites — public surface. Contract: shared/api/sites.ts, docs/sites.md.
 *
 * `openPublishDialog({ kind, sources, folder })` is what the file browser's "Publish…" action and
 * the command palette call; with no `sources` the dialog asks for a folder itself.
 * `openZipDeployDialog({ slug? })` deploys a built site from a zip.
 */
export type { PublishKind } from "./lib/kinds"
export type {
  PublishRequest,
  PublishDialogProps,
} from "./components/PublishDialog"
export { sitesQueryKey, sitesQueryOptions } from "./api"

export const publishDialog = createDialogStore<PublishRequest>()
export const zipDeployDialog = createDialogStore<{ slug?: string }>()

export function openPublishDialog(request: PublishRequest): void {
  publishDialog.open(request)
}

export function openZipDeployDialog(options: { slug?: string } = {}): void {
  zipDeployDialog.open(options)
}

const PublishDialog = React.lazy(() =>
  import("./components/PublishDialog").then((module) => ({
    default: module.PublishDialog,
  }))
)
const ZipDeployDialog = React.lazy(() =>
  import("./components/ZipDeployDialog").then((module) => ({
    default: module.ZipDeployDialog,
  }))
)

/** Mounted once by the shell; the dialogs load on first use. */
export function SitesHost() {
  bindSitesClient(useQueryClient())
  useSyncSitesEnabled()
  const publish = publishDialog.use()
  const zip = zipDeployDialog.use()
  return React.createElement(
    React.Suspense,
    { fallback: null },
    publish.payload
      ? React.createElement(PublishDialog, {
          ...publish.payload,
          open: publish.isOpen,
          onOpenChange: (open: boolean) =>
            open ? publishDialog.open(publish.payload!) : publishDialog.close(),
        })
      : null,
    zip.payload
      ? React.createElement(ZipDeployDialog, {
          ...zip.payload,
          open: zip.isOpen,
          onOpenChange: (open: boolean) =>
            open ? zipDeployDialog.open(zip.payload!) : zipDeployDialog.close(),
        })
      : null
  )
}
