import * as React from "react"
import { Link } from "@tanstack/react-router"
import {
  ArrowUpRightIcon,
  MousePointerClickIcon,
  PlugIcon,
  PlugZapIcon,
} from "lucide-react"

import { PageContainer, PageHeader } from "@/components/page"
import { buttonVariants } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { useT } from "@/lib/i18n"

import { ConnectionCard } from "./components/ConnectionCard"
import { ToolList } from "./components/ToolList"
import { ToolRunner, type EditorMode } from "./components/ToolRunner"
import { usePlayground } from "./use-playground"

/**
 * `/playground`: talk to this drive's `/mcp` from the browser — as the signed-in owner by default,
 * or with a pasted access token — list the tools, fill in arguments and run them.
 */
export function PlaygroundPage() {
  const t = useT()
  const playground = usePlayground()
  const [mode, setMode] = React.useState<EditorMode>("form")
  const runnerRef = React.useRef<HTMLDivElement>(null)
  const { connection, tool, tools } = playground

  const select = (name: string) => {
    playground.select(name)
    // Below lg the runner sits under the list: bring it into view.
    if (window.matchMedia?.("(max-width: 1023px)").matches) {
      const reduce = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches
      requestAnimationFrame(() =>
        runnerRef.current?.scrollIntoView({
          behavior: reduce ? "auto" : "smooth",
          block: "start",
        })
      )
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title={t("playground.title")}
        description={t("playground.description")}
        actions={
          <Link
            to="/settings/{-$section}"
            params={{ section: "integrations" }}
            className={buttonVariants({ variant: "outline" })}
          >
            <PlugZapIcon data-icon="inline-start" />
            {t("playground.clientConfig")}
            <ArrowUpRightIcon
              data-icon="inline-end"
              className="text-muted-foreground"
            />
          </Link>
        }
      />

      <ConnectionCard playground={playground} />

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[19rem_minmax(0,1fr)]">
        <ToolList
          tools={tools}
          loading={connection.status === "connecting"}
          selected={tool?.name ?? null}
          onSelect={select}
          className="max-h-[24rem] lg:sticky lg:top-6 lg:max-h-[calc(100dvh-9rem)]"
        />

        <div ref={runnerRef} className="min-w-0 scroll-mt-20">
          {tool && connection.status === "ready" ? (
            <ToolRunner
              key={tool.name}
              tool={tool}
              args={playground.args}
              onArgs={(next) => playground.setArgs(tool.name, next)}
              mode={mode}
              onMode={setMode}
              onRun={(args) => void playground.run(tool.name, args)}
              running={playground.running === tool.name}
              record={playground.lastRun}
              protocolVersion={connection.protocolVersion}
            />
          ) : (
            <Empty className="min-h-[22rem] rounded-3xl border border-dashed bg-surface/60">
              <EmptyHeader>
                <EmptyMedia
                  variant="icon"
                  className="size-12 rounded-2xl bg-brand-soft text-brand-strong"
                >
                  {connection.status === "ready" ? (
                    <MousePointerClickIcon className="size-6" />
                  ) : (
                    <PlugIcon className="size-6" />
                  )}
                </EmptyMedia>
                <EmptyTitle>
                  {connection.status === "ready"
                    ? t("playground.pickTool")
                    : t("playground.notConnected")}
                </EmptyTitle>
                <EmptyDescription>
                  {connection.status === "ready"
                    ? t("playground.pickToolHint")
                    : t("playground.notConnectedHint")}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </div>
      </div>
    </PageContainer>
  )
}
