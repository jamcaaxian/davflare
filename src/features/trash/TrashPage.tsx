import * as React from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { SearchIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"
import type { TrashItem } from "@shared/api"

import { ConfirmDialog } from "@/components/confirm-dialog"
import { PageContainer, PageHeader } from "@/components/page"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import { Skeleton } from "@/components/ui/skeleton"
import { folderQueryKey, goToFolder, ItemRowGroup } from "@/features/files"
import { useNow } from "@/features/shares"
import { isApiError } from "@/lib/api"
import { configQueryOptions } from "@/lib/config"
import { formatBytes, formatDate } from "@/lib/format"
import { useLocale, useT } from "@/lib/i18n"
import { parentKey } from "@/lib/paths"

import { trashApi, trashQueryKey, trashQueryOptions } from "./api"
import { TrashRow } from "./components/TrashRow"
import {
  DEFAULT_RETENTION_DAYS,
  filterTrash,
  groupByDeletedDay,
  summarizeRestore,
} from "./lib/trash"

/** `/trash`: deleted items by day, with restore, delete forever and empty. */
export function TrashPage() {
  const t = useT()
  const locale = useLocale()
  const client = useQueryClient()
  const now = useNow(60_000)
  const query = useQuery(trashQueryOptions())
  const config = useQuery(configQueryOptions())
  const retentionDays =
    config.data?.trashRetentionDays ?? DEFAULT_RETENTION_DAYS
  const [search, setSearch] = React.useState("")
  const [restoring, setRestoring] = React.useState<ReadonlySet<string>>(
    new Set()
  )
  const [deleting, setDeleting] = React.useState<TrashItem | null>(null)
  const [emptying, setEmptying] = React.useState(false)

  const items = query.data
  const groups = React.useMemo(
    () => (items ? groupByDeletedDay(filterTrash(items, search), now) : []),
    [items, search, now]
  )
  const totalSize = React.useMemo(
    () => (items ?? []).reduce((sum, item) => sum + item.size, 0),
    [items]
  )

  function removeFromCache(keys: readonly string[]) {
    const gone = new Set(keys)
    client.setQueryData<TrashItem[]>(trashQueryKey, (old) =>
      old?.filter((item) => !gone.has(item.trashKey))
    )
  }

  async function restore(item: TrashItem) {
    setRestoring((all) => new Set(all).add(item.trashKey))
    try {
      const summary = summarizeRestore(await trashApi.restore([item.trashKey]))
      if (summary.restored.length > 0) {
        removeFromCache(summary.restored)
        void client.invalidateQueries({
          queryKey: folderQueryKey(parentKey(item.originalKey)),
        })
        toast.success(t("trash.restored", { count: 1, name: item.name }), {
          action: {
            label: t("trash.showInFiles"),
            onClick: () =>
              goToFolder({
                folder: parentKey(item.originalKey),
                reveal: item.originalKey,
              }),
          },
        })
      } else if (summary.conflicts.length > 0) {
        toast.warning(t("trash.conflict", { name: item.name }), {
          duration: 8000,
        })
      } else {
        const message = summary.errors[0]?.message
        toast.error(
          t("trash.restoreFailed", {
            name: item.name,
            reason: message ? `：${message}` : "",
          })
        )
      }
    } catch (error) {
      toast.error(isApiError(error) ? error.message : t("common.unknownError"))
    } finally {
      setRestoring((all) => {
        const next = new Set(all)
        next.delete(item.trashKey)
        return next
      })
    }
  }

  async function guarded(action: () => Promise<void>) {
    try {
      await action()
    } catch (error) {
      toast.error(isApiError(error) ? error.message : t("common.unknownError"))
      throw error
    }
  }

  return (
    <PageContainer className="max-w-4xl">
      <PageHeader
        title={t("trash.title")}
        description={t("trash.description")}
        actions={
          items && items.length > 0 ? (
            <Button
              variant="outline"
              className="text-destructive hover:text-destructive"
              onClick={() => setEmptying(true)}
            >
              <Trash2Icon data-icon="inline-start" />
              {t("trash.emptyTrash")}
            </Button>
          ) : null
        }
      />

      {items && items.length > 0 ? (
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <InputGroup className="sm:max-w-xs">
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("trash.searchPlaceholder")}
              aria-label={t("trash.searchPlaceholder")}
            />
          </InputGroup>
          <p className="px-1 numeric text-[0.8125rem] text-muted-foreground">
            {t("trash.summary", {
              count: items.length,
              size: formatBytes(totalSize, locale),
            })}
          </p>
        </div>
      ) : null}

      {query.isPending ? (
        <div className="space-y-2" aria-busy>
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-[3.75rem] rounded-[1.25rem]" />
          ))}
        </div>
      ) : query.isError ? (
        <Empty className="min-h-[18rem] rounded-4xl border border-dashed bg-surface/60">
          <EmptyHeader>
            <EmptyMedia
              variant="icon"
              className="size-12 rounded-2xl bg-destructive/10 text-destructive"
            >
              <Trash2Icon className="size-6" />
            </EmptyMedia>
            <EmptyTitle>{t("trash.loadFailed")}</EmptyTitle>
            <EmptyDescription>
              {isApiError(query.error)
                ? query.error.message
                : t("common.unknownError")}
            </EmptyDescription>
          </EmptyHeader>
          <Button variant="secondary" onClick={() => void query.refetch()}>
            {t("common.retry")}
          </Button>
        </Empty>
      ) : items && items.length === 0 ? (
        <Empty className="min-h-[22rem] rounded-4xl border border-dashed bg-surface/60">
          <EmptyHeader>
            <EmptyMedia
              variant="icon"
              className="size-12 rounded-2xl bg-brand-soft text-brand-strong"
            >
              <Trash2Icon className="size-6" />
            </EmptyMedia>
            <EmptyTitle>{t("trash.emptyTitle")}</EmptyTitle>
            <EmptyDescription>
              {retentionDays < 0
                ? t("trash.emptyBodyKept")
                : t("trash.emptyBody", { days: retentionDays })}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : groups.length === 0 ? (
        <Empty className="min-h-[14rem] rounded-4xl border border-dashed bg-surface/60">
          <EmptyHeader>
            <EmptyMedia
              variant="icon"
              className="size-12 rounded-2xl bg-muted text-muted-foreground"
            >
              <SearchIcon className="size-6" />
            </EmptyMedia>
            <EmptyTitle>{t("trash.noMatches")}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-8">
          {groups.map((group) => (
            <section key={group.id} aria-labelledby={`trash-${group.id}`}>
              <h2
                id={`trash-${group.id}`}
                className="mb-2.5 px-1 text-[0.8125rem] font-medium text-muted-foreground"
              >
                {group.bucket.kind === "today"
                  ? t("trash.today")
                  : group.bucket.kind === "yesterday"
                    ? t("trash.yesterday")
                    : formatDate(group.bucket.date, locale, now)}
              </h2>
              <ItemRowGroup>
                {group.items.map((item) => (
                  <TrashRow
                    key={item.trashKey}
                    item={item}
                    now={now}
                    retentionDays={retentionDays}
                    restoring={restoring.has(item.trashKey)}
                    onRestore={(target) => void restore(target)}
                    onDelete={setDeleting}
                  />
                ))}
              </ItemRowGroup>
            </section>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(next) => (next ? undefined : setDeleting(null))}
        icon={<Trash2Icon />}
        title={t("trash.deleteTitle", { name: deleting?.name ?? "" })}
        description={t("trash.deleteBody")}
        confirmLabel={t("trash.deleteForever")}
        onConfirm={() =>
          guarded(async () => {
            if (!deleting) return
            await trashApi.remove([deleting.trashKey])
            removeFromCache([deleting.trashKey])
            toast.success(t("trash.deleted"))
          })
        }
      />
      <ConfirmDialog
        open={emptying}
        onOpenChange={setEmptying}
        icon={<Trash2Icon />}
        title={t("trash.emptyConfirmTitle")}
        description={t("trash.emptyConfirmBody", {
          count: items?.length ?? 0,
          size: formatBytes(totalSize, locale),
        })}
        confirmLabel={t("trash.emptyTrash")}
        onConfirm={() =>
          guarded(async () => {
            await trashApi.empty()
            client.setQueryData<TrashItem[]>(trashQueryKey, [])
            toast.success(t("trash.emptied"))
          })
        }
      />
    </PageContainer>
  )
}
