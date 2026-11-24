import { AlertCircleIcon, RotateCcwIcon, XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { formatBytes } from "@/lib/format"
import { useLocale, useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import type { UploadEntry } from "../hooks/use-image-uploads"

/** Images on their way up: one row each with a progress bar; failures offer retry. */
export function UploadList({
  entries,
  onRetry,
  onDismiss,
}: {
  entries: readonly UploadEntry[]
  onRetry: (id: number) => void
  onDismiss: (id: number) => void
}) {
  const t = useT()
  const locale = useLocale()
  if (entries.length === 0) return null
  return (
    <ul
      aria-label={t("images.uploading")}
      className="mb-6 grid gap-2 sm:grid-cols-2"
    >
      {entries.map((entry) => {
        const failed = entry.status === "failed"
        const percent = Math.round(entry.progress * 100)
        return (
          <li
            key={entry.id}
            data-testid="upload-row"
            className="flex items-center gap-3 rounded-2xl bg-card p-3 shadow-card ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.08]"
          >
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-baseline justify-between gap-3 text-[0.8125rem]">
                <span className="truncate font-medium">{entry.name}</span>
                <span
                  className={cn(
                    "shrink-0 numeric text-xs",
                    failed ? "text-destructive" : "text-muted-foreground"
                  )}
                >
                  {failed ? t("images.failed") : `${percent}%`}
                </span>
              </div>
              {failed ? (
                <p className="flex items-center gap-1.5 truncate text-xs text-destructive">
                  <AlertCircleIcon className="size-3.5 shrink-0" />
                  <span className="truncate">{entry.error}</span>
                </p>
              ) : (
                <div
                  role="progressbar"
                  aria-label={entry.name}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percent}
                  className="h-1.5 overflow-hidden rounded-full bg-foreground/10"
                >
                  <div
                    className="h-full rounded-full bg-brand transition-[width] duration-150 ease-out-strong"
                    style={{ width: `${percent}%` }}
                  />
                </div>
              )}
              <span className="sr-only numeric">
                {formatBytes(entry.size, locale)}
              </span>
            </div>
            {failed ? (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("images.retry")}
                onClick={() => onRetry(entry.id)}
              >
                <RotateCcwIcon />
              </Button>
            ) : null}
            {failed ? (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("images.dismiss")}
                onClick={() => onDismiss(entry.id)}
              >
                <XIcon />
              </Button>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
