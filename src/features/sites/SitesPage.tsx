import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import {
  ArchiveRestoreIcon,
  GlobeIcon,
  PlusIcon,
  SearchIcon,
} from "lucide-react"
import type { SiteSummary } from "@shared/api"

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
import { ChoiceChips } from "@/features/shares"
import { isApiError } from "@/lib/api"
import { configQueryOptions, useFeatureFlags } from "@/lib/config"
import { useT } from "@/lib/i18n"

import { mergeStats, sitesQueryOptions, sitesStatsQueryOptions } from "./api"
import { DeleteSiteDialog } from "./components/DeleteSiteDialog"
import { SiteCard } from "./components/SiteCard"
import { SiteSettingsDialog } from "./components/SiteSettingsDialog"
import {
  NoHostBanner,
  SitesDisabled,
  SitesEmpty,
} from "./components/SitesNotices"
import {
  filterSites,
  kindsPresent,
  sortSites,
  type KindFilter,
} from "./lib/filter"
import { kindMeta } from "./lib/kinds"
import { openPublishDialog, openZipDeployDialog } from "./index"

/** `/sites`: every published site with its address, protection and size; publish, configure, deploy, delete. */
export function SitesPage() {
  const t = useT()
  const flags = useFeatureFlags()
  const config = useQuery(configQueryOptions())
  const enabled = flags.sites
  const list = useQuery({ ...sitesQueryOptions(), enabled })
  const stats = useQuery({
    ...sitesStatsQueryOptions(enabled && list.isSuccess),
  })

  const [search, setSearch] = React.useState("")
  const [kind, setKind] = React.useState<KindFilter>("all")
  const [configuring, setConfiguring] = React.useState<SiteSummary | null>(null)
  const [deleting, setDeleting] = React.useState<SiteSummary | null>(null)

  const sitesHost = list.data?.sitesHost ?? config.data?.sitesHost ?? null
  const sites = React.useMemo(
    () => (list.data ? sortSites(mergeStats(list.data.sites, stats.data)) : []),
    [list.data, stats.data]
  )
  const present = React.useMemo(() => kindsPresent(sites), [sites])
  const activeKind = kind === "all" || present.includes(kind) ? kind : "all"
  const visible = React.useMemo(
    () => filterSites(sites, search, activeKind),
    [sites, search, activeKind]
  )
  const hostUnset = enabled && list.isSuccess && !sitesHost && config.isSuccess
  // The settings dialog edits the live record, so it shows the saved state after a save.
  const live = configuring
    ? (sites.find((site) => site.slug === configuring.slug) ?? configuring)
    : null

  const actions = enabled ? (
    <>
      <Button variant="secondary" onClick={() => openZipDeployDialog()}>
        <ArchiveRestoreIcon data-icon="inline-start" />
        {t("sites.deployZip")}
      </Button>
      <Button
        onClick={() =>
          openPublishDialog({ kind: "site", sources: [], folder: "" })
        }
      >
        <PlusIcon data-icon="inline-start" />
        {t("sites.newSite")}
      </Button>
    </>
  ) : undefined

  const newSiteButton = (
    <Button
      onClick={() =>
        openPublishDialog({ kind: "site", sources: [], folder: "" })
      }
    >
      <PlusIcon data-icon="inline-start" />
      {t("sites.newSite")}
    </Button>
  )

  return (
    <PageContainer>
      <PageHeader
        title={t("sites.title")}
        description={t("sites.description")}
        actions={actions}
      />

      {!enabled ? (
        <SitesDisabled />
      ) : (
        <>
          {hostUnset ? <NoHostBanner /> : null}

          {sites.length > 0 ? (
            <div className="mb-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <InputGroup className="lg:max-w-xs">
                <InputGroupAddon>
                  <SearchIcon />
                </InputGroupAddon>
                <InputGroupInput
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={t("sites.searchPlaceholder")}
                  aria-label={t("sites.searchPlaceholder")}
                />
              </InputGroup>
              {present.length > 1 ? (
                <ChoiceChips
                  value={activeKind}
                  onValueChange={setKind}
                  label={t("sites.filterLabel")}
                  options={[
                    { value: "all" as KindFilter, label: t("sites.filterAll") },
                    ...present.map((value) => ({
                      value: value as KindFilter,
                      label: t(kindMeta(value).label),
                    })),
                  ]}
                />
              ) : null}
            </div>
          ) : null}

          {list.isPending ? (
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy>
              {Array.from({ length: 6 }, (_, index) => (
                <li key={index}>
                  <Skeleton className="h-[14rem] rounded-3xl" />
                </li>
              ))}
            </ul>
          ) : list.isError ? (
            <Empty className="min-h-[18rem] rounded-4xl border border-dashed bg-surface/60">
              <EmptyHeader>
                <EmptyMedia
                  variant="icon"
                  className="size-12 rounded-2xl bg-destructive/10 text-destructive"
                >
                  <GlobeIcon className="size-6" />
                </EmptyMedia>
                <EmptyTitle>{t("sites.loadFailed")}</EmptyTitle>
                <EmptyDescription>
                  {isApiError(list.error)
                    ? list.error.message
                    : t("common.unknownError")}
                </EmptyDescription>
              </EmptyHeader>
              <Button variant="secondary" onClick={() => void list.refetch()}>
                {t("common.retry")}
              </Button>
            </Empty>
          ) : sites.length === 0 ? (
            <SitesEmpty action={newSiteButton} />
          ) : visible.length === 0 ? (
            <Empty className="min-h-[14rem] rounded-4xl border border-dashed bg-surface/60">
              <EmptyHeader>
                <EmptyMedia
                  variant="icon"
                  className="size-12 rounded-2xl bg-muted text-muted-foreground"
                >
                  <SearchIcon className="size-6" />
                </EmptyMedia>
                <EmptyTitle>{t("sites.noMatches")}</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {visible.map((site) => (
                <SiteCard
                  key={site.slug}
                  site={site}
                  sitesHost={sitesHost}
                  onSettings={setConfiguring}
                  onDeploy={(target) =>
                    openZipDeployDialog({ slug: target.slug })
                  }
                  onDelete={setDeleting}
                />
              ))}
            </ul>
          )}
        </>
      )}

      {live ? (
        <SiteSettingsDialog
          open
          onOpenChange={(open) => (open ? undefined : setConfiguring(null))}
          site={live}
          sitesHost={sitesHost}
        />
      ) : null}
      <DeleteSiteDialog site={deleting} onClose={() => setDeleting(null)} />
    </PageContainer>
  )
}
