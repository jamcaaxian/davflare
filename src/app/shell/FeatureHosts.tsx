import { MediaHost } from "@/features/media"
import { PasteHost } from "@/features/paste"
import { RequestsHost } from "@/features/requests"
import { SharesHost } from "@/features/shares"
import { SitesHost } from "@/features/sites"
import { TransfersHost } from "@/features/transfers"

/** One mount point per feature that opens dialogs/overlays imperatively. */
export function FeatureHosts() {
  return (
    <>
      <MediaHost />
      <TransfersHost />
      <SharesHost />
      <RequestsHost />
      <PasteHost />
      <SitesHost />
    </>
  )
}
