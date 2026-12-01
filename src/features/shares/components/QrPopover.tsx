import { QrCodeIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { useT } from "@/lib/i18n"

import { QrCode } from "./QrCode"

/** An icon button that opens a popover with the link's QR code. */
export function QrPopover({
  url,
  className,
}: {
  url: string
  className?: string
}) {
  const t = useT()
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("shares.qr")}
                  className={className}
                />
              }
            />
          }
        >
          <QrCodeIcon />
        </TooltipTrigger>
        <TooltipContent>{t("shares.qr")}</TooltipContent>
      </Tooltip>
      <PopoverContent
        align="end"
        className="w-auto items-center gap-2.5 rounded-3xl p-3"
      >
        <QrCode value={url} size={176} label={t("shares.qr")} />
        <p className="text-center text-xs text-muted-foreground">
          {t("shares.qrHint")}
        </p>
      </PopoverContent>
    </Popover>
  )
}
