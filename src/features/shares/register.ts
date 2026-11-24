import { Link2Icon, LinkIcon } from "lucide-react"
import { toast } from "sonner"

import { registerFileAction } from "@/lib/file-actions"
import { translate } from "@/lib/i18n"

import { invalidateShares, sharesApi } from "./api"
import { copyText } from "./lib/clipboard"
import { openShareDialog } from "./index"

const single = ({ items }: { items: readonly unknown[] }) => items.length === 1

/* Share dialog: expiry, optional extract code, QR. */
registerFileAction({
  id: "shares.create",
  group: "share",
  label: "shares.share",
  icon: Link2Icon,
  order: 10,
  surfaces: ["context", "selection"],
  when: single,
  run: ({ items }) => openShareDialog(items[0]!),
})

/** One-click link: a 7-day link without a code, copied straight to the clipboard. */
registerFileAction({
  id: "shares.copy-link",
  group: "share",
  label: "shares.copyShareLink",
  icon: LinkIcon,
  order: 20,
  surfaces: ["context"],
  when: single,
  run: async ({ items }) => {
    const item = items[0]!
    try {
      const share = await sharesApi.create({
        key: item.key,
        expiresInHours: 24 * 7,
      })
      invalidateShares()
      await copyText(share.url, translate("shares.shareLinkReady"))
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : translate("common.unknownError")
      )
    }
  },
})
