import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import { Link2Icon, SearchIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"
import type { ShareSummary } from "@shared/api"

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

import { sharesQueryOptions, useRevokeShare } from "./api"
import { ShareCard } from "./components/ShareCard"
import { useNow } from "./hooks/use-now"
import { filterShares, type ShareFilter } from "./lib/filter"

/** `/shares`: every link you have shared, with search, an active/expired filter and revoke. */
export function SharesPage() {
  const t = useT()
  const now = useNow(60_000)
  const query = useQuery(sharesQueryOptions())
  const revoke = useRevokeShare()
  const [search, setSearch] = React.useState("")
  const [filter, setFilter] = React.useState<ShareFilter>("all")
  const [revoking, setRevoking] = React.useState<ShareSummary | null>(null)

  const shares = query.data
  const visible = React.useMemo(
    () => (shares ? filterShares(shares, search, filter, now) : []),
    [shares, search, filter, now]
  )

  return (
    <PageContainer>
      <PageHeader
        title={t("shares.title")}
        description={t("shares.description")}
      />

      {shares && shares.length > 0 ? (
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <InputGroup className="sm:max-w-xs">
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("shares.searchPlaceholder")}
              aria-label={t("shares.searchPlaceholder")}
            />
          </InputGroup>
          <SegmentedControl
            value={filter}
            onValueChange={setFilter}
            aria-label={t("shares.filterLabel")}
            options={[
              { value: "all", label: t("shares.filterAll") },
              { value: "active", label: t("shares.filterActive") },
              { value: "expired", label: t("shares.filterExpired") },
            ]}
          />
        </div>
      ) : null}

      {query.isPending ? (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy>
          {Array.from({ length: 6 }, (_, index) => (
            <li key={index}>
              <Skeleton className="h-[10.5rem] rounded-3xl" />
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
              <Link2Icon className="size-6" />
            </EmptyMedia>
            <EmptyTitle>{t("shares.loadFailed")}</EmptyTitle>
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
      ) : shares && shares.length === 0 ? (
        <Empty className="min-h-[22rem] rounded-4xl border border-dashed bg-surface/60">
          <EmptyHeader>
            <EmptyMedia
              variant="icon"
              className="size-12 rounded-2xl bg-brand-soft text-brand-strong"
            >
              <Link2Icon className="size-6" />
            </EmptyMedia>
            <EmptyTitle>{t("shares.emptyTitle")}</EmptyTitle>
            <EmptyDescription>{t("shares.emptyBody")}</EmptyDescription>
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
            <EmptyTitle>{t("shares.noMatches")}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((share) => (
            <ShareCard key={share.token} share={share} onRevoke={setRevoking} />
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(next) => (next ? undefined : setRevoking(null))}
        icon={<Trash2Icon />}
        title={t("shares.revokeTitle")}
        description={t("shares.revokeBody", { name: revoking?.name ?? "" })}
        confirmLabel={t("shares.revoke")}
        onConfirm={async () => {
          if (!revoking) return
          try {
            await revoke.mutateAsync(revoking.token)
            toast.success(t("shares.revoked"))
          } catch (error) {
            toast.error(
              isApiError(error) ? error.message : t("common.unknownError")
            )
            throw error
          }
        }}
      />
    </PageContainer>
  )
}
