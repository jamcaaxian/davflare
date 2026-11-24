import * as React from "react"
import { CheckIcon, CopyIcon, DownloadIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

/** Copy text and confirm with a toast; returns whether the clipboard accepted it. */
export function useCopy() {
  const t = useT()
  return React.useCallback(
    async (text: string, label?: string) => {
      try {
        await navigator.clipboard.writeText(text)
        toast.success(
          label ? t("settings.copiedThing", { label }) : t("common.copied")
        )
        return true
      } catch {
        toast.error(t("common.unknownError"))
        return false
      }
    },
    [t]
  )
}

/** Trigger a browser download of a text file. */
export function downloadText(
  filename: string,
  content: string,
  type = "text/plain;charset=utf-8"
) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = filename
  anchor.rel = "noopener"
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Icon button that flips to a check mark for a moment after copying. */
export function CopyButton({
  value,
  label,
  className,
  size = "icon-sm",
}: {
  value: string
  label: string
  className?: string
  size?: "icon-sm" | "icon-xs" | "icon"
}) {
  const t = useT()
  const copy = useCopy()
  const [copied, setCopied] = React.useState(false)
  React.useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1600)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <Button
      type="button"
      variant="ghost"
      size={size}
      aria-label={`${t("common.copy")} ${label}`}
      className={cn("text-muted-foreground hover:text-foreground", className)}
      onClick={async () => setCopied(await copy(value, label))}
    >
      {copied ? <CheckIcon className="text-success" /> : <CopyIcon />}
    </Button>
  )
}

/** A labelled, copyable value on a sunken well (addresses, usernames, tokens). */
export function CopyField({
  label,
  value,
  hint,
  mono = true,
  className,
}: {
  label: string
  value: string
  hint?: React.ReactNode
  mono?: boolean
  className?: string
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="px-1 text-xs font-medium text-muted-foreground">
        {label}
      </div>
      <div className="flex min-h-10 items-center gap-2 rounded-2xl bg-surface-sunken py-1.5 pr-1.5 pl-3.5 ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.08]">
        <span
          className={cn(
            "min-w-0 flex-1 text-sm break-all select-all",
            mono && "font-mono text-[0.8125rem]"
          )}
        >
          {value}
        </span>
        <CopyButton value={value} label={label} />
      </div>
      {hint ? (
        <p className="px-1 text-xs text-pretty text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  )
}

/** Monospace snippet with copy (and optional download) in the corner. */
export function CodeBlock({
  code,
  label,
  filename,
  className,
  maxHeight = "18rem",
}: {
  code: string
  label: string
  /** Offers a download of `code` under this name. */
  filename?: string
  className?: string
  maxHeight?: string
}) {
  const t = useT()
  return (
    <div
      className={cn(
        "group/code relative rounded-2xl bg-surface-sunken ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.08]",
        className
      )}
    >
      <pre
        className="overflow-auto px-4 py-3.5 pr-20 font-mono text-[0.78125rem] leading-relaxed whitespace-pre text-foreground/90"
        style={{ maxHeight }}
      >
        {code}
      </pre>
      <div className="absolute top-2 right-2 flex items-center gap-0.5 rounded-full bg-surface-sunken/90 backdrop-blur-sm">
        {filename ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`${t("settings.download")} ${filename}`}
            className="text-muted-foreground hover:text-foreground"
            onClick={() => downloadText(filename, code)}
          >
            <DownloadIcon />
          </Button>
        ) : null}
        <CopyButton value={code} label={label} />
      </div>
    </div>
  )
}
