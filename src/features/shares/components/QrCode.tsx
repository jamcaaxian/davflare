import * as React from "react"

import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

/**
 * Scannable QR code. Always dark-on-white (phones read that best) on a soft white plate, so it
 * also reads in dark mode. The encoder is loaded on demand.
 */
export function QrCode({
  value,
  size = 168,
  label,
  className,
}: {
  value: string
  size?: number
  /** Accessible description (the image alt). */
  label: string
  className?: string
}) {
  const [src, setSrc] = React.useState<string | null>(null)

  React.useEffect(() => {
    let alive = true
    import("qrcode")
      .then(({ default: QR }) =>
        QR.toDataURL(value, {
          margin: 1,
          width: size * 2,
          errorCorrectionLevel: "M",
          color: { dark: "#141414", light: "#ffffff" },
        })
      )
      .then((url) => {
        if (alive) setSrc(url)
      })
      .catch(() => {
        if (alive) setSrc(null)
      })
    return () => {
      alive = false
    }
  }, [value, size])

  return (
    <div
      className={cn(
        "inline-flex rounded-3xl bg-white p-3 shadow-card ring-1 ring-black/5",
        className
      )}
    >
      {src ? (
        <img
          src={src}
          width={size}
          height={size}
          alt={label}
          className="block rounded-xl"
        />
      ) : (
        <Skeleton
          className="rounded-xl bg-black/5"
          style={{ width: size, height: size }}
        />
      )}
    </div>
  )
}
