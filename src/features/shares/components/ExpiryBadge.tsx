import { ClockIcon, InfinityIcon, TimerOffIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { useNow } from "../hooks/use-now"
import { timeLeft } from "../lib/expiry"

/** "Expires in 3 days" / "Never expires" / "Expired" pill; turns warm in the last day. */
export function ExpiryBadge({
  expiresAt,
  className,
}: {
  expiresAt: string | null
  className?: string
}) {
  const t = useT()
  const now = useNow()
  const left = timeLeft(expiresAt, now)

  if (left.state === "never") {
    return (
      <Badge
        variant="secondary"
        className={cn("h-6 gap-1.5 px-2.5", className)}
      >
        <InfinityIcon />
        {t("shares.neverExpires")}
      </Badge>
    )
  }
  if (left.state === "expired") {
    return (
      <Badge
        variant="destructive"
        className={cn("h-6 gap-1.5 px-2.5", className)}
      >
        <TimerOffIcon />
        {t("shares.expired")}
      </Badge>
    )
  }
  const label =
    left.unit === "minutes"
      ? t("shares.leftMinutes", { count: left.count })
      : left.unit === "hours"
        ? t("shares.leftHours", { count: left.count })
        : t("shares.leftDays", { count: left.count })
  return (
    <Badge
      variant="secondary"
      className={cn(
        "h-6 gap-1.5 px-2.5 numeric",
        left.urgent && "bg-brand-soft text-brand-strong",
        className
      )}
    >
      <ClockIcon />
      {label}
    </Badge>
  )
}
