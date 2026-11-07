import * as React from "react"
import QRCode from "qrcode"

import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

/** Black-on-white QR (scanners need the contrast, so it stays white in dark mode too). */
export function QrCode({ value, label, className }: { value: string; label: string; className?: string }) {
  const [src, setSrc] = React.useState<string | null>(null)
  React.useEffect(() => {
    let alive = true
    QRCode.toDataURL(value, { margin: 1, width: 384, errorCorrectionLevel: "M", color: { dark: "#0a0a0a", light: "#ffffff" } })
      .then((url) => alive && setSrc(url))
      .catch(() => alive && setSrc(null))
    return () => {
      alive = false
    }
  }, [value])
  return (
    <div className={cn("rounded-3xl bg-white p-3 shadow-card ring-1 ring-black/5", className)}>
      {src ? <img src={src} alt={label} className="size-full rounded-xl [image-rendering:pixelated]" /> : <Skeleton className="size-full rounded-xl" />}
    </div>
  )
}
