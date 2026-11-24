import * as React from "react"
import { CheckIcon, CopyIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { copyText } from "@/features/shares"
import { useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

/** Icon button that copies `value` and flips to a check mark for a moment. */
export function CopyIconButton({
  value,
  label,
  message,
  className,
}: {
  value: string
  /** Accessible name (also the tooltip-less label). */
  label: string
  /** Toast text; defaults to "Copied". */
  message?: string
  className?: string
}) {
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
      size="icon-sm"
      aria-label={label}
      className={cn("text-muted-foreground hover:text-foreground", className)}
      onClick={async () => setCopied(await copyText(value, message))}
    >
      {copied ? <CheckIcon className="text-success" /> : <CopyIcon />}
    </Button>
  )
}

/** Monospace block on a sunken well with a copy button in the corner. */
export function CodePanel({
  code,
  copyLabel,
  className,
  maxHeight = "28rem",
  "data-testid": testId,
}: {
  code: string
  copyLabel: string
  className?: string
  maxHeight?: string
  "data-testid"?: string
}) {
  const t = useT()
  return (
    <div
      className={cn(
        "group/code relative min-w-0 rounded-2xl bg-surface-sunken ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.08]",
        className
      )}
    >
      <pre
        data-testid={testId}
        tabIndex={0}
        className="overflow-auto overscroll-x-contain rounded-2xl px-4 py-3.5 pr-14 font-mono text-[0.78125rem] leading-relaxed whitespace-pre text-foreground/90 outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        style={{ maxHeight }}
      >
        {code}
      </pre>
      <div className="absolute top-2 right-2 rounded-full bg-surface-sunken/90 backdrop-blur-sm">
        <CopyIconButton
          value={code}
          label={copyLabel}
          message={t("common.copied")}
        />
      </div>
    </div>
  )
}
