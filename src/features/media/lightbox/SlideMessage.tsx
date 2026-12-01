import * as React from "react"
import type { ListItem } from "@shared/api"
import { DownloadIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { FileIcon } from "@/features/files"
import { downloadFile } from "@/features/transfers"
import { useLocale, useT } from "@/lib/i18n"
import { formatBytes, formatDate } from "@/lib/format"

/**
 * Centred card for files the lightbox cannot render (and for load failures): the file's icon,
 * what it is, and the way forward — download.
 */
export function SlideMessage({
  item,
  icon: Icon,
  title,
  description,
  children,
}: {
  item: ListItem
  icon?: React.ComponentType<{ className?: string }>
  title?: string
  description?: string
  children?: React.ReactNode
}) {
  const t = useT()
  const locale = useLocale()
  const meta = [
    formatBytes(item.size, locale),
    formatDate(item.mtime ?? item.uploaded, locale),
  ]
    .filter(Boolean)
    .join(" · ")
  return (
    <div className="absolute inset-0 flex items-center justify-center p-6">
      <div
        data-no-gesture
        className="flex w-full max-w-sm flex-col items-center gap-5 rounded-4xl bg-popover/90 px-6 pt-8 pb-6 text-center text-popover-foreground shadow-float ring-1 ring-foreground/10 backdrop-blur-xl"
      >
        <div className="relative">
          {Icon ? (
            <span className="flex size-16 items-center justify-center rounded-3xl bg-muted text-muted-foreground">
              <Icon className="size-7" />
            </span>
          ) : (
            <span className="block size-20 overflow-hidden rounded-3xl">
              <FileIcon item={item} variant="tile" />
            </span>
          )}
        </div>
        <div className="min-w-0 space-y-1.5">
          <p className="text-base font-semibold text-balance break-all">
            {title ?? item.name}
          </p>
          {title ? (
            <p className="text-sm break-all text-muted-foreground">
              {item.name}
            </p>
          ) : null}
          {description ? (
            <p className="text-sm text-pretty text-muted-foreground">
              {description}
            </p>
          ) : null}
          <p className="numeric text-xs text-muted-foreground">{meta}</p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            onClick={() =>
              downloadFile({
                key: item.key,
                name: item.name,
                size: item.size,
                contentType: item.contentType,
              })
            }
          >
            <DownloadIcon data-icon="inline-start" />
            {t("media.download")}
          </Button>
          {children}
        </div>
      </div>
    </div>
  )
}
