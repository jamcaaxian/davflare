import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import { InboxIcon, OctagonXIcon, SearchIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"
import type { CollectView } from "@shared/api"

import { ConfirmDialog } from "@/components/confirm-dialog"
import { PageContainer, PageHeader } from "@/components/page"
import { SegmentedControl } from "@/components/segmented-control"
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
import { isApiError } from "@/lib/api"
import { useT } from "@/lib/i18n"

import {
  requestsQueryOptions,
  useDeleteRequest,
  useDisableRequest,
} from "./api"
import { RequestCard } from "./components/RequestCard"
import { matchesRequest, type RequestFilter } from "./lib/usage"

/** `/requests`: upload-only links you handed out, their state and how much they've received. */
export function RequestsPage() {
  const t = useT()
  const query = useQuery(requestsQueryOptions())
  const disable = useDisableRequest()
  const remove = useDeleteRequest()
  const [search, setSearch] = React.useState("")
  const [filter, setFilter] = React.useState<RequestFilter>("all")
  const [disabling, setDisabling] = React.useState<CollectView | null>(null)
  const [deleting, setDeleting] = React.useState<CollectView | null>(null)

  const requests = query.data
  const visible = React.useMemo(
    () => requests?.filter((r) => matchesRequest(r, search, filter)) ?? [],
    [requests, search, filter]
  )

  async function run(action: () => Promise<unknown>, success: string) {
    try {
      await action()
      toast.success(success)
    } catch (error) {
      toast.error(isApiError(error) ? error.message : t("common.unknownError"))
      throw error
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title={t("requests.title")}
        description={t("requests.description")}
      />

      {requests && requests.length > 0 ? (
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <InputGroup className="sm:max-w-xs">
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("requests.searchPlaceholder")}
              aria-label={t("requests.searchPlaceholder")}
            />
          </InputGroup>
          <SegmentedControl
            value={filter}
            onValueChange={setFilter}
            aria-label={t("requests.filterLabel")}
            options={[
              { value: "all", label: t("requests.filterAll") },
              { value: "active", label: t("requests.filterActive") },
              { value: "closed", label: t("requests.filterClosed") },
            ]}
          />
        </div>
      ) : null}

      {query.isPending ? (
        <ul className="grid gap-4 lg:grid-cols-2" aria-busy>
          {Array.from({ length: 4 }, (_, index) => (
            <li key={index}>
              <Skeleton className="h-[16rem] rounded-3xl" />
            </li>
          ))}
        </ul>
      ) : query.isError ? (
        <Empty className="min-h-[18rem] rounded-4xl border border-dashed bg-surface/60">
          <EmptyHeader>
            <EmptyMedia
              variant="icon"
              className="size-12 rounded-2xl bg-destructive/10 text-destructive"
            >
              <InboxIcon className="size-6" />
            </EmptyMedia>
            <EmptyTitle>{t("requests.loadFailed")}</EmptyTitle>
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
      ) : requests && requests.length === 0 ? (
        <Empty className="min-h-[22rem] rounded-4xl border border-dashed bg-surface/60">
          <EmptyHeader>
            <EmptyMedia
              variant="icon"
              className="size-12 rounded-2xl bg-brand-soft text-brand-strong"
            >
              <InboxIcon className="size-6" />
            </EmptyMedia>
            <EmptyTitle>{t("requests.emptyTitle")}</EmptyTitle>
            <EmptyDescription>{t("requests.emptyBody")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : visible.length === 0 ? (
        <Empty className="min-h-[14rem] rounded-4xl border border-dashed bg-surface/60">
          <EmptyHeader>
            <EmptyMedia
              variant="icon"
              className="size-12 rounded-2xl bg-muted text-muted-foreground"
            >
              <SearchIcon className="size-6" />
            </EmptyMedia>
            <EmptyTitle>{t("requests.noMatches")}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {visible.map((request) => (
            <RequestCard
              key={request.token}
              request={request}
              onDisable={setDisabling}
              onDelete={setDeleting}
            />
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={disabling !== null}
        onOpenChange={(next) => (next ? undefined : setDisabling(null))}
        icon={<OctagonXIcon />}
        title={t("requests.disableTitle")}
        description={t("requests.disableBody")}
        confirmLabel={t("requests.disable")}
        onConfirm={() =>
          disabling
            ? run(
                () => disable.mutateAsync(disabling.token),
                t("requests.disabled")
              )
            : undefined
        }
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(next) => (next ? undefined : setDeleting(null))}
        icon={<Trash2Icon />}
        title={t("requests.deleteTitle")}
        description={t("requests.deleteBody")}
        confirmLabel={t("requests.delete")}
        onConfirm={() =>
          deleting
            ? run(
                () => remove.mutateAsync(deleting.token),
                t("requests.deleted")
              )
            : undefined
        }
      />
    </PageContainer>
  )
}
