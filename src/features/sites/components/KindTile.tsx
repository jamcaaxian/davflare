import type { SiteKind } from "@shared/api"

import { cn } from "@/lib/utils"

import { kindMeta } from "../lib/kinds"

/** The tinted rounded icon that stands for a kind of site. */
export function KindTile({
  kind,
  className,
  iconClassName,
}: {
  kind: SiteKind | null | undefined
  className?: string
  iconClassName?: string
}) {
  const { icon: Icon, tile } = kindMeta(kind)
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-11 shrink-0 items-center justify-center rounded-2xl",
        tile,
        className
      )}
    >
      <Icon className={cn("size-5", iconClassName)} />
    </span>
  )
}
