import * as React from "react"
import { ClockIcon, XIcon } from "lucide-react"
import type { ListItem } from "@shared/api"

import { PageContainer, PageHeader } from "@/components/page"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { useSession } from "@/features/auth"
import { formatBytes, formatRelativeTime } from "@/lib/format"
import { useLocale, useT, type MessageKey } from "@/lib/i18n"
import { parentKey } from "@/lib/paths"

import { ItemRow, ItemRowGroup } from "./components/ItemRow"
import { openItem } from "./model/navigation"
import { groupRecent, type RecentBucket } from "./model/recent"
import { useRecent, useRecentEntries, type RecentEntry } from "./model/stores"

const BUCKET_LABELS: Record<RecentBucket, MessageKey> = {
  today: "files.today",
  yesterday: "files.yesterday",
  thisWeek: "files.thisWeek",
  earlier: "files.earlier",
}

/** `/recent`: files and folders opened on this device, newest first, grouped by day. */
export function RecentPage() {
  const t = useT()
  const user = useSession().data?.username ?? ""
  const entries = useRecentEntries(user)
  const clear = useRecent((state) => state.clear)
  // Recomputed when the list changes; "today" only drifts if the page stays open past midnight.
  const groups = React.useMemo(() => groupRecent(entries), [entries])

  return (
    <PageContainer className="max-w-4xl">
      <PageHeader
        title={t("files.recentTitle")}
        description={t("files.recentDescription")}
        actions={
          entries.length ? (
            <Button
              variant="ghost"
              className="text-muted-foreground max-sm:-ml-3"
              onClick={() => clear(user)}
            >
              {t("files.clearRecent")}
            </Button>
          ) : null
        }
      />
      {groups.length === 0 ? (
        <Empty className="min-h-[22rem] rounded-4xl border border-dashed bg-surface/60">
          <EmptyHeader>
            <EmptyMedia
              variant="icon"
              className="size-12 rounded-2xl bg-brand-soft text-brand-strong"
            >
              <ClockIcon className="size-6" />
            </EmptyMedia>
            <EmptyTitle>{t("files.recentEmptyTitle")}</EmptyTitle>
            <EmptyDescription>
              {t("files.recentEmptyDescription")}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-8">
          {groups.map((group) => (
            <section
              key={group.bucket}
              aria-labelledby={`recent-${group.bucket}`}
            >
              <h2
                id={`recent-${group.bucket}`}
                className="mb-2.5 px-1 text-[0.8125rem] font-medium text-muted-foreground"
              >
                {t(BUCKET_LABELS[group.bucket])}
              </h2>
              <ItemRowGroup>
                {group.entries.map((entry, index) => (
                  <RecentRow
                    key={entry.key}
                    entry={entry}
                    user={user}
                    siblings={group.entries}
                    index={index}
                  />
                ))}
              </ItemRowGroup>
            </section>
          ))}
        </div>
      )}
    </PageContainer>
  )
}

function asItem(entry: RecentEntry): ListItem {
  return {
    ...entry,
    uploaded: entry.uploaded ?? null,
    updated: entry.updated ?? null,
    etag: entry.etag ?? null,
  }
}

function RecentRow({
  entry,
  user,
  siblings,
  index,
}: {
  entry: RecentEntry
  user: string
  siblings: readonly RecentEntry[]
  index: number
}) {
  const t = useT()
  const locale = useLocale()
  const remove = useRecent((state) => state.remove)
  const item = React.useMemo(() => asItem(entry), [entry])
  const meta = [
    entry.isDir ? "" : formatBytes(entry.size, locale),
    formatRelativeTime(entry.openedAt, locale),
  ]
    .filter(Boolean)
    .join(" · ")
  const open = React.useCallback(
    (target: ListItem, origin: HTMLElement) => {
      const folder = parentKey(target.key)
      openItem(target, {
        siblings: siblings
          .filter((each) => parentKey(each.key) === folder)
          .map(asItem),
        origin,
      })
    },
    [siblings]
  )

  return (
    <ItemRow
      item={item}
      meta={meta}
      index={index}
      onOpen={open}
      extra={
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("files.removeFromRecent")}
          title={t("files.removeFromRecent")}
          onClick={() => remove(user, entry.key)}
          className="text-muted-foreground opacity-0 transition-opacity group-hover/row:opacity-100 focus-visible:opacity-100 max-md:hidden"
        >
          <XIcon />
        </Button>
      }
    />
  )
}
