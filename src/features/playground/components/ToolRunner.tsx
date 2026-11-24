import * as React from "react"
import { PlayIcon, SquareTerminalIcon, TriangleAlertIcon } from "lucide-react"
import type { McpTool } from "@shared/api"

import { SegmentedControl } from "@/components/segmented-control"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { copyText } from "@/features/shares"
import { useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import {
  buildCurl,
  mcpEndpointUrl,
  toolCallRequest,
  type RunRecord,
} from "../mcp-client"
import { fieldsOf, formatArgs, parseArgsText, type Args } from "../schema-form"
import { groupOf, isWriteTool, toolTitle } from "../tool-meta"
import { ArgumentsForm } from "./ArgumentsForm"
import { RunResult } from "./RunResult"
import { ToolBadges } from "./ToolBadges"
import { GroupTile } from "./ToolList"

export type EditorMode = "form" | "json"

const isMac =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)

function Section({
  title,
  action,
  children,
  className,
}: {
  title: string
  action?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  const id = React.useId()
  return (
    <section
      aria-labelledby={id}
      className={cn("space-y-3.5 p-5 sm:p-6", className)}
    >
      <div className="flex min-h-7 items-center justify-between gap-3">
        <h3 id={id} className="text-[0.9375rem] font-semibold tracking-tight">
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  )
}

/**
 * One tool: header (name, title, description, annotations), arguments as a generated form or raw
 * JSON, run + curl, and the last result. Mount it with `key={tool.name}` so drafts reset per tool.
 */
export function ToolRunner({
  tool,
  args,
  onArgs,
  mode,
  onMode,
  onRun,
  running,
  record,
  protocolVersion,
}: {
  tool: McpTool
  args: Args
  onArgs: (next: Args) => void
  mode: EditorMode
  onMode: (mode: EditorMode) => void
  onRun: (args: Args) => void
  running: boolean
  record: RunRecord | undefined
  protocolVersion: string
}) {
  const t = useT()
  const fields = React.useMemo(() => fieldsOf(tool), [tool])
  const [draft, setDraft] = React.useState(() => formatArgs(args))
  const [draftError, setDraftError] = React.useState<string | null>(null)

  const parseDraft = (): Args | null => {
    const parsed = parseArgsText(draft)
    if (parsed.ok) {
      setDraftError(null)
      return parsed.value
    }
    setDraftError(
      t(
        parsed.error === "invalid"
          ? "playground.invalidJson"
          : "playground.argumentsMustBeObject"
      )
    )
    return null
  }

  const switchMode = (next: EditorMode) => {
    if (next === mode) return
    if (next === "json") {
      setDraft(formatArgs(args))
      setDraftError(null)
      onMode("json")
      return
    }
    const parsed = parseDraft()
    if (!parsed) return
    onArgs(parsed)
    onMode("form")
  }

  const currentArgs = (): Args | null => {
    if (mode === "form") return args
    const parsed = parseDraft()
    if (parsed) onArgs(parsed)
    return parsed
  }

  const submit = () => {
    if (running) return
    const callArgs = currentArgs()
    if (callArgs) onRun(callArgs)
  }

  const copyCurl = async () => {
    const callArgs = currentArgs()
    if (!callArgs) return
    const request = { ...toolCallRequest(tool.name, callArgs), id: 1 }
    await copyText(
      buildCurl(mcpEndpointUrl(), request, protocolVersion),
      t("playground.curlCopied")
    )
  }

  const group = groupOf(tool.name)
  const writes = isWriteTool(tool)

  return (
    <article
      data-testid="tool-runner"
      data-tool={tool.name}
      onKeyDown={(event) => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault()
          submit()
        }
      }}
      className="min-w-0 divide-y divide-border/60 overflow-hidden rounded-3xl bg-card shadow-card ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.07]"
    >
      <header className="flex items-start gap-4 p-5 sm:p-6">
        <GroupTile
          group={group}
          className="size-11 rounded-2xl [&_svg]:size-5"
        />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h2 className="font-mono text-base font-semibold tracking-tight break-all">
              {tool.name}
            </h2>
            <ToolBadges annotations={tool.annotations} withHints />
          </div>
          <p className="text-sm font-medium">{toolTitle(tool, t)}</p>
          <p className="max-w-prose text-[0.8125rem] text-pretty text-muted-foreground">
            {tool.description}
          </p>
        </div>
      </header>

      <Section
        title={t("playground.arguments")}
        action={
          <SegmentedControl<EditorMode>
            size="sm"
            aria-label={t("playground.arguments")}
            value={mode}
            onValueChange={switchMode}
            options={[
              { value: "form", label: t("playground.modeForm") },
              { value: "json", label: t("playground.modeJson") },
            ]}
          />
        }
      >
        {mode === "form" ? (
          <ArgumentsForm
            toolName={tool.name}
            fields={fields}
            args={args}
            onArgs={onArgs}
          />
        ) : (
          <div className="space-y-1.5">
            <Textarea
              aria-label={t("playground.modeJson")}
              data-testid="args-json"
              value={draft}
              spellCheck={false}
              aria-invalid={draftError ? true : undefined}
              onChange={(event) => {
                setDraft(event.target.value)
                if (draftError) setDraftError(null)
              }}
              className="max-h-[28rem] min-h-36 font-mono text-[0.8125rem] leading-relaxed"
            />
            {draftError ? (
              <p role="alert" className="px-1 text-xs text-destructive">
                {draftError}
              </p>
            ) : null}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button onClick={submit} disabled={running} data-testid="run-tool">
            {running ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <PlayIcon data-icon="inline-start" />
            )}
            {running ? t("playground.running") : t("playground.run")}
            <Kbd className="ml-1 hidden bg-primary-foreground/15 text-primary-foreground/80 sm:inline-flex">
              {isMac ? "⌘↵" : "Ctrl ↵"}
            </Kbd>
          </Button>
          <Button variant="outline" onClick={() => void copyCurl()}>
            <SquareTerminalIcon data-icon="inline-start" />
            {t("playground.copyCurl")}
          </Button>
          {writes ? (
            <span className="flex items-center gap-1.5 px-1 text-xs text-pretty text-muted-foreground">
              <TriangleAlertIcon
                className="size-3.5 shrink-0 text-warning"
                aria-hidden
              />
              {t("playground.writeWarning")}
            </span>
          ) : null}
        </div>
      </Section>

      <Section title={t("playground.result")}>
        <RunResult record={record} running={running} />
      </Section>
    </article>
  )
}
