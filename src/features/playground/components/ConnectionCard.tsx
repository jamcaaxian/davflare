import * as React from "react"
import {
  CheckIcon,
  CircleAlertIcon,
  KeyRoundIcon,
  PlugIcon,
  RefreshCwIcon,
  UserRoundIcon,
} from "lucide-react"

import { SegmentedControl } from "@/components/segmented-control"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { mcpEndpointUrl } from "../mcp-client"
import type { AuthMode, Playground } from "../use-playground"
import { CopyIconButton } from "./CodePanel"

function StatusTile({
  status,
}: {
  status: Playground["connection"]["status"]
}) {
  const Icon =
    status === "ready"
      ? CheckIcon
      : status === "error"
        ? CircleAlertIcon
        : status === "connecting"
          ? Spinner
          : PlugIcon
  return (
    <span
      aria-hidden
      data-status={status}
      className={cn(
        "flex size-12 shrink-0 items-center justify-center rounded-2xl transition-colors duration-200",
        status === "ready" && "bg-success/15 text-success",
        status === "error" && "bg-destructive/12 text-destructive",
        (status === "connecting" || status === "idle") &&
          "bg-muted text-muted-foreground"
      )}
    >
      <Icon className="size-6" />
    </span>
  )
}

export function ConnectionCard({ playground }: { playground: Playground }) {
  const t = useT()
  const { connection, mode, setMode, token, setToken, connect } = playground
  const endpoint = React.useMemo(() => mcpEndpointUrl(), [])
  const tokenId = React.useId()
  const hintId = React.useId()

  const headline = {
    idle: t("playground.statusIdle"),
    connecting: t("playground.statusConnecting"),
    ready: t("playground.statusReady"),
    error: t("playground.statusError"),
  }[connection.status]

  let detail =
    mode === "session" ? t("playground.sessionNote") : t("playground.tokenNote")
  if (connection.status === "ready") {
    detail = `${t("playground.serverSummary", {
      name: connection.serverInfo.name,
      version: connection.serverInfo.version,
      protocol: connection.protocolVersion,
      count: connection.tools.length,
    })} · ${t("playground.duration", { ms: connection.durationMs })}`
  } else if (connection.status === "error") {
    detail = connection.httpStatus
      ? `${t("playground.httpStatus", { status: connection.httpStatus })} · ${connection.message}`
      : connection.message
  }

  return (
    <section
      aria-label={t("playground.connection")}
      data-testid="connection"
      data-status={connection.status}
      className="rounded-3xl bg-card p-5 shadow-card ring-1 ring-foreground/[0.04] sm:p-6 dark:ring-foreground/[0.07]"
    >
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <StatusTile status={connection.status} />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div
              role="status"
              aria-live="polite"
              className="text-lg font-semibold tracking-tight"
            >
              {headline}
            </div>
            <p
              className={cn(
                "text-sm text-pretty break-words",
                connection.status === "error"
                  ? "text-destructive"
                  : "text-muted-foreground"
              )}
            >
              {detail}
            </p>
            <div className="flex max-w-full items-center gap-1.5 pt-1">
              <span className="shrink-0 text-xs font-medium text-muted-foreground">
                {t("playground.endpoint")}
              </span>
              <code className="min-w-0 truncate rounded-full bg-surface-sunken px-2.5 py-1 font-mono text-[0.75rem] text-foreground/85 ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.08]">
                {endpoint}
              </code>
              <CopyIconButton
                value={endpoint}
                label={`${t("common.copy")} ${t("playground.endpoint")}`}
                className="size-7"
              />
            </div>
          </div>
        </div>

        <div className="flex w-full flex-col gap-3 lg:w-auto lg:max-w-[26rem] lg:items-end">
          <div className="flex items-center justify-between gap-3 lg:justify-end">
            <SegmentedControl<AuthMode>
              aria-label={t("playground.authLabel")}
              value={mode}
              onValueChange={setMode}
              options={[
                {
                  value: "session",
                  label: t("playground.authSession"),
                  icon: UserRoundIcon,
                },
                {
                  value: "token",
                  label: t("playground.authToken"),
                  icon: KeyRoundIcon,
                },
              ]}
            />
            {mode === "session" ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={connection.status === "connecting"}
                onClick={() => void connect("session")}
              >
                <RefreshCwIcon data-icon="inline-start" />
                {t("playground.reconnect")}
              </Button>
            ) : null}
          </div>
          {mode === "token" ? (
            <form
              className="w-full space-y-1.5 lg:w-[26rem]"
              onSubmit={(event) => {
                event.preventDefault()
                void connect("token")
              }}
            >
              <label htmlFor={tokenId} className="sr-only">
                {t("playground.tokenLabel")}
              </label>
              <div className="flex gap-2">
                <Input
                  id={tokenId}
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={t("playground.tokenPlaceholder")}
                  aria-describedby={hintId}
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  className="font-mono text-[0.8125rem]"
                />
                <Button
                  type="submit"
                  disabled={connection.status === "connecting"}
                >
                  {connection.status === "connecting" ? (
                    <Spinner data-icon="inline-start" />
                  ) : null}
                  {t("playground.connect")}
                </Button>
              </div>
              <p
                id={hintId}
                className="px-1 text-xs text-pretty text-muted-foreground"
              >
                {t("playground.tokenHint")}
              </p>
            </form>
          ) : null}
        </div>
      </div>
    </section>
  )
}
