import { AlertTriangleIcon, FolderIcon, XIcon } from "lucide-react"
import type { ListItem } from "@shared/api"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from "@/components/ui/progress"
import { Spinner } from "@/components/ui/spinner"
import { formatBytes } from "@/lib/format"
import { useT, type MessageKey } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import {
  kindMeta,
  publishKindOf,
  siteKindOf,
  type PublishKind,
} from "../lib/kinds"
import type { DocsIssue } from "../lib/docs"
import type { LimitIssue } from "../lib/partition"
import {
  isActive,
  isInterrupted,
  publishPercent,
  type PublishState,
} from "../lib/publish-state"

/** Kind chooser: wrapped pills with the kind's icon. */
export function KindChips({
  value,
  onValueChange,
  kinds,
  disabled,
}: {
  value: PublishKind
  onValueChange: (kind: PublishKind) => void
  kinds: readonly PublishKind[]
  disabled?: boolean
}) {
  const t = useT()
  return (
    <div
      role="radiogroup"
      aria-label={t("sites.kindLabel")}
      className="flex flex-wrap gap-1.5"
    >
      {kinds.map((kind) => {
        const meta = kindMeta(siteKindOf(kind))
        const Icon = meta.icon
        const active = kind === value
        return (
          <button
            key={kind}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onValueChange(kind)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[0.8125rem] font-medium transition-[background-color,color,box-shadow] duration-150 outline-none",
              "focus-visible:ring-3 focus-visible:ring-ring/30 disabled:opacity-50",
              active
                ? "bg-primary text-primary-foreground shadow-card"
                : "bg-muted text-muted-foreground hover-device:hover:bg-accent hover-device:hover:text-foreground"
            )}
          >
            <Icon className="size-3.5" />
            {t(meta.label)}
          </button>
        )
      })}
    </div>
  )
}

export { publishKindOf }

const EMPTY_KEYS = {
  site: "sites.emptySite",
  album: "sites.emptyAlbum",
  dir: "sites.emptyDir",
  docs: "sites.emptyDocs",
  podcast: "sites.emptyPodcast",
  downloads: "sites.emptyDownloads",
  bookshelf: "sites.emptyBookshelf",
  nav: "sites.emptyNav",
} as const satisfies Record<PublishKind, MessageKey>

export function limitText(
  t: ReturnType<typeof useT>,
  kind: PublishKind,
  issue: LimitIssue | DocsIssue,
  locale: "zh" | "en"
): string {
  switch (issue.type) {
    case "empty":
      return t(EMPTY_KEYS[kind])
    case "count":
      return "docs" in issue
        ? t("sites.limitCountDocs", {
            count: issue.count,
            docs: issue.docs,
            images: issue.images,
            max: issue.max,
          })
        : t("sites.limitCount", { count: issue.count, max: issue.max })
    case "size":
      return t("sites.limitSize", {
        size: formatBytes(issue.bytes, locale),
        max: formatBytes(issue.max, locale),
      })
  }
}

/** The chosen source and what a publish takes from it. */
export function SourceSummary({
  folder,
  line,
  ignored,
  loading,
  onClear,
}: {
  folder: ListItem | null
  /** "12 photos · 38 MB" */
  line: string | null
  ignored: number
  loading: boolean
  onClear?: () => void
}) {
  const t = useT()
  return (
    <div
      className="flex items-center gap-3 rounded-3xl bg-surface-sunken p-3"
      data-testid="publish-source"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-background shadow-card">
        {loading ? (
          <Spinner className="size-4" />
        ) : (
          <FolderIcon className="size-4 text-(--kind-folder)" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          {folder ? folder.name : t("sites.selection")}
        </p>
        <p className="numeric text-xs text-muted-foreground" aria-live="polite">
          {loading ? t("sites.reading") : line}
          {!loading && ignored > 0
            ? ` · ${t("sites.ignored", { count: ignored })}`
            : ""}
        </p>
      </div>
      {onClear ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t("sites.changeFolder")}
          onClick={onClear}
        >
          <XIcon />
        </Button>
      ) : null}
    </div>
  )
}

/** Progress, cancel hint and what an interrupted publish left behind. */
export function StagedProgress({
  state,
  label,
}: {
  state: PublishState
  /** "Copying files" etc. per phase. */
  label: string
}) {
  const t = useT()
  const percent = publishPercent(state)
  if (isActive(state)) {
    return (
      <Progress value={percent} aria-label={t("sites.progressLabel")}>
        <ProgressLabel>{label}</ProgressLabel>
        <ProgressValue />
      </Progress>
    )
  }
  if (state.phase === "failed" || state.phase === "canceled") {
    return (
      <Alert
        variant={state.phase === "failed" ? "destructive" : "default"}
        data-testid="publish-interrupted"
      >
        <AlertTriangleIcon />
        <AlertTitle>
          {state.phase === "failed"
            ? t("sites.publishFailed")
            : t("sites.publishCanceled")}
        </AlertTitle>
        <AlertDescription>
          {state.error ? <span className="block">{state.error}</span> : null}
          {isInterrupted(state) ? (
            <span className="block">{t("sites.interruptedHint")}</span>
          ) : null}
        </AlertDescription>
      </Alert>
    )
  }
  return null
}
