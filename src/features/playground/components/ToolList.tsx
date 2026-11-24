import * as React from "react"
import {
  ArrowDownUpIcon,
  BotIcon,
  FolderIcon,
  GlobeIcon,
  SearchIcon,
  Share2Icon,
  WrenchIcon,
} from "lucide-react"
import type { McpTool } from "@shared/api"

import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import { Skeleton } from "@/components/ui/skeleton"
import { useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import {
  GROUP_LABEL,
  GROUP_TONE,
  groupOf,
  groupTools,
  toolTitle,
  type ToolGroup,
} from "../tool-meta"
import { ToolBadges } from "./ToolBadges"

const GROUP_ICON: Record<
  ToolGroup,
  React.ComponentType<{ className?: string }>
> = {
  files: FolderIcon,
  transfer: ArrowDownUpIcon,
  sharing: Share2Icon,
  sites: GlobeIcon,
  agents: BotIcon,
  other: WrenchIcon,
}

/** A small tinted tile per tool group (file-kind tokens, like the settings icons). */
export function GroupTile({
  group,
  className,
}: {
  group: ToolGroup
  className?: string
}) {
  const Icon = GROUP_ICON[group]
  const tone = GROUP_TONE[group]
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-[0.6rem] text-white shadow-[inset_0_1px_0_oklch(1_0_0/0.25)] [&_svg]:size-3.5",
        className
      )}
      style={{
        background: `linear-gradient(160deg, color-mix(in oklch, var(${tone}) 82%, white), var(${tone}))`,
      }}
    >
      <Icon />
    </span>
  )
}

function ListSkeleton() {
  return (
    <div className="space-y-1 px-2 py-3" aria-hidden>
      {Array.from({ length: 7 }, (_, index) => (
        <div
          key={index}
          className="flex items-center gap-3 rounded-2xl px-2.5 py-2"
        >
          <Skeleton className="size-7 rounded-[0.6rem]" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-24 rounded-full" />
            <Skeleton className="h-3 w-36 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  )
}

export function ToolList({
  tools,
  loading,
  selected,
  onSelect,
  className,
}: {
  tools: readonly McpTool[]
  loading: boolean
  selected: string | null
  onSelect: (name: string) => void
  className?: string
}) {
  const t = useT()
  const [query, setQuery] = React.useState("")
  const sections = groupTools(tools, query, t)

  return (
    <aside
      aria-label={t("playground.tools")}
      className={cn(
        "flex min-h-0 flex-col overflow-hidden rounded-3xl bg-card shadow-card ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.07]",
        className
      )}
    >
      <div className="space-y-3 px-4 pt-4 pb-2">
        <div className="flex items-baseline justify-between px-1">
          <h2 className="text-[0.9375rem] font-semibold tracking-tight">
            {t("playground.tools")}
          </h2>
          {tools.length > 0 ? (
            <span className="numeric text-xs text-muted-foreground">
              {tools.length}
            </span>
          ) : null}
        </div>
        <InputGroup className="h-8">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("playground.filterTools")}
            aria-label={t("playground.filterTools")}
            disabled={tools.length === 0}
            className="text-[0.8125rem]"
          />
        </InputGroup>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2">
        {loading && tools.length === 0 ? (
          <ListSkeleton />
        ) : tools.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-pretty text-muted-foreground">
            {t("playground.connectFirst")}
          </p>
        ) : sections.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-muted-foreground">
            {t("playground.noToolsMatch")}
          </p>
        ) : (
          sections.map((section) => (
            <div key={section.group} className="pt-2">
              <h3 className="px-3 pt-1 pb-1.5 text-[0.6875rem] font-medium tracking-wide text-muted-foreground uppercase">
                {t(GROUP_LABEL[section.group])}
              </h3>
              <ul className="space-y-0.5">
                {section.tools.map((tool) => {
                  const active = tool.name === selected
                  return (
                    <li key={tool.name}>
                      <button
                        type="button"
                        data-tool={tool.name}
                        aria-current={active ? "true" : undefined}
                        onClick={() => onSelect(tool.name)}
                        className={cn(
                          "group flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left outline-none",
                          "transition-[background-color,box-shadow] duration-150 ease-out-strong focus-visible:ring-2 focus-visible:ring-ring/40",
                          active
                            ? "bg-selection ring-1 ring-selection-ring"
                            : "hover-device:hover:bg-muted/60"
                        )}
                      >
                        <GroupTile group={groupOf(tool.name)} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-mono text-[0.8125rem] font-medium">
                            {tool.name}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {toolTitle(tool, t)}
                          </span>
                        </span>
                        <ToolBadges
                          annotations={tool.annotations}
                          primaryOnly
                          className="shrink-0"
                        />
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))
        )}
      </div>
    </aside>
  )
}
