import * as React from "react"
import {
  CheckIcon,
  CircleAlertIcon,
  TerminalSquareIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react"

import { SegmentedControl } from "@/components/segmented-control"
import { Spinner } from "@/components/ui/spinner"
import { formatBytes } from "@/lib/format"
import { useLocale, useT, type MessageKey } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import type { RunOutcome, RunRecord } from "../mcp-client"
import { CodePanel } from "./CodePanel"

const TONE: Record<
  RunOutcome["kind"],
  {
    label: MessageKey
    icon: React.ComponentType<{ className?: string }>
    className: string
  }
> = {
  ok: {
    label: "playground.resultOk",
    icon: CheckIcon,
    className: "bg-success/12 text-success",
  },
  "tool-error": {
    label: "playground.resultToolError",
    icon: TriangleAlertIcon,
    className: "bg-warning/15 text-warning",
  },
  "rpc-error": {
    label: "playground.resultRpcError",
    icon: CircleAlertIcon,
    className: "bg-destructive/10 text-destructive dark:bg-destructive/20",
  },
  "http-error": {
    label: "playground.resultHttpError",
    icon: XIcon,
    className: "bg-destructive/10 text-destructive dark:bg-destructive/20",
  },
}

/** The human-readable body of an outcome: pretty JSON when the tool answered JSON. */
export function formattedOutcome(outcome: RunOutcome): string {
  switch (outcome.kind) {
    case "ok":
    case "tool-error":
      return outcome.json !== undefined
        ? JSON.stringify(outcome.json, null, 2)
        : outcome.text
    case "rpc-error":
      return JSON.stringify(
        outcome.data === undefined
          ? { code: outcome.code, message: outcome.message }
          : {
              code: outcome.code,
              message: outcome.message,
              data: outcome.data,
            },
        null,
        2
      )
    case "http-error":
      return outcome.message
  }
}

type View = "pretty" | "raw"

export function RunResult({
  record,
  running,
}: {
  record: RunRecord | undefined
  running: boolean
}) {
  const t = useT()
  const locale = useLocale()
  const [view, setView] = React.useState<View>("pretty")

  if (!record) {
    return (
      <div className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border/80 px-6 py-8 text-center">
        {running ? (
          <Spinner className="size-5 text-muted-foreground" />
        ) : (
          <TerminalSquareIcon
            className="size-5 text-muted-foreground"
            aria-hidden
          />
        )}
        <p className="text-sm text-muted-foreground">
          {running ? t("playground.running") : t("playground.resultEmpty")}
        </p>
      </div>
    )
  }

  const { outcome } = record
  const tone = TONE[outcome.kind]
  const Icon = tone.icon
  const pretty = formattedOutcome(outcome)
  const raw = record.raw === null ? pretty : JSON.stringify(record.raw, null, 2)
  const code = view === "raw" ? raw : pretty || t("playground.emptyResponse")
  const bytes = new TextEncoder().encode(
    outcome.kind === "ok" || outcome.kind === "tool-error" ? outcome.text : ""
  ).length

  return (
    <div
      data-testid="run-result"
      data-outcome={outcome.kind}
      aria-busy={running}
      className={cn(
        "space-y-3 transition-opacity duration-150",
        running && "opacity-60"
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span
            role="status"
            className={cn(
              "inline-flex h-6 items-center gap-1.5 rounded-full pr-2.5 pl-2 text-xs font-medium",
              tone.className
            )}
          >
            <Icon className="size-3.5" />
            {t(tone.label)}
            {outcome.kind === "rpc-error" ? (
              <span className="numeric">{outcome.code}</span>
            ) : null}
          </span>
          <span className="numeric text-xs text-muted-foreground">
            {t("playground.duration", { ms: record.durationMs })}
            {record.status
              ? ` · ${t("playground.httpStatus", { status: record.status })}`
              : ""}
            {bytes > 0 ? ` · ${formatBytes(bytes, locale)}` : ""}
          </span>
        </div>
        {record.raw !== null ? (
          <SegmentedControl<View>
            size="sm"
            aria-label={t("playground.result")}
            value={view}
            onValueChange={setView}
            options={[
              { value: "pretty", label: t("playground.showPretty") },
              { value: "raw", label: t("playground.showRaw") },
            ]}
          />
        ) : null}
      </div>
      <CodePanel
        code={code}
        copyLabel={t("playground.copyResult")}
        data-testid="result-body"
      />
    </div>
  )
}
