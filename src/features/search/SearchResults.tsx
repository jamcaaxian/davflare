import * as React from "react"
import { useInfiniteQuery } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { SearchIcon, SearchXIcon, XIcon } from "lucide-react"
import type { ListItem } from "@shared/api"

import { SegmentedControl } from "@/components/segmented-control"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { ItemRow, ItemRowGroup, openItem } from "@/features/files"
import { filesApi } from "@/lib/api"
import { formatBytes, formatRelativeTime } from "@/lib/format"
import { useLocale, useT } from "@/lib/i18n"
import { basename } from "@/lib/paths"
import { cn } from "@/lib/utils"

import { Highlight } from "./HighlightedText"
import {
  applyFilter,
  countByFilter,
  SEARCH_FILTERS,
  searchItemToListItem,
  type SearchFilter,
} from "./model"

const PAGE_SIZE = 100

function useSearch(query: string, folder: string) {
  const prefix = folder ? `${folder}/` : undefined
  return useInfiniteQuery({
    queryKey: ["search", query, prefix ?? ""],
    queryFn: ({ pageParam, signal }) =>
      filesApi.search({
        q: query,
        limit: PAGE_SIZE,
        cursor: pageParam,
        prefix,
        signal,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.hasMore ? last.nextCursor : undefined),
    enabled: query.trim().length > 0,
    staleTime: 30_000,
  })
}

/** Full search results for `?q=` on a files URL: scope (this folder / everything) and kind filters. */
export function SearchResults({
  query,
  folder,
}: {
  query: string
  folder: string
}) {
  const t = useT()
  const navigate = useNavigate()
  const search = useSearch(query, folder)
  const [filter, setFilter] = React.useState<SearchFilter>("all")

  const items = React.useMemo(
    () =>
      (search.data?.pages ?? []).flatMap((page) =>
        page.items.map(searchItemToListItem)
      ),
    [search.data]
  )
  const counts = React.useMemo(() => countByFilter(items), [items])
  const visible = React.useMemo(
    () => applyFilter(items, filter),
    [items, filter]
  )
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = search

  // Infinite scroll: load the next page when the end of the list comes near.
  const [sentinel, setSentinel] = React.useState<HTMLDivElement | null>(null)
  React.useEffect(() => {
    if (
      !sentinel ||
      !hasNextPage ||
      typeof IntersectionObserver === "undefined"
    )
      return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !isFetchingNextPage) void fetchNextPage()
      },
      { rootMargin: "600px 0px" }
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [sentinel, hasNextPage, isFetchingNextPage, fetchNextPage])

  const setQuery = React.useCallback(
    (next: string) =>
      void navigate({
        to: "/files/$",
        params: { _splat: folder },
        search: (previous) => ({ ...previous, q: next || undefined }),
        replace: true,
      }),
    [navigate, folder]
  )

  const setScope = (scope: "here" | "all", origin: string) =>
    void navigate({
      to: "/files/$",
      params: { _splat: scope === "all" ? "" : origin },
      search: { q: query },
    })

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pt-5 pb-32 sm:px-6 md:pt-8 md:pb-14 lg:px-10">
      <SearchField query={query} onCommit={setQuery} />

      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        {folder ? (
          <SegmentedControl
            aria-label={t("search.scope")}
            value="here"
            onValueChange={(value) => setScope(value, folder)}
            options={[
              {
                value: "here",
                label: t("search.scopeHere", { folder: basename(folder) }),
              },
              { value: "all", label: t("search.scopeAll") },
            ]}
          />
        ) : (
          <p className="text-[0.8125rem] font-medium text-muted-foreground">
            {t("search.scopeAll")}
          </p>
        )}
        <p
          className="numeric text-[0.8125rem] text-muted-foreground"
          aria-live="polite"
        >
          {search.isPending && search.fetchStatus !== "idle"
            ? t("search.searching")
            : search.isSuccess
              ? t("search.resultCount", {
                  count: items.length,
                  more: hasNextPage ? 1 : 0,
                })
              : null}
        </p>
      </div>

      {items.length > 0 ? (
        <div
          role="tablist"
          aria-label={t("search.filterLabel")}
          className="-mx-4 mt-4 flex [scrollbar-width:none] gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0"
        >
          {SEARCH_FILTERS.filter(
            (entry) => entry.id === "all" || counts[entry.id] > 0
          ).map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={filter === entry.id}
              onClick={() => setFilter(entry.id)}
              className={cn(
                "flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[0.8125rem] font-medium transition-[background-color,color,box-shadow] duration-150 outline-none",
                "focus-visible:ring-2 focus-visible:ring-ring/40",
                filter === entry.id
                  ? "bg-primary text-primary-foreground shadow-card"
                  : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              {t(entry.label)}
              <span
                className={cn(
                  "numeric text-xs",
                  filter === entry.id ? "opacity-70" : "opacity-60"
                )}
              >
                {counts[entry.id]}
              </span>
            </button>
          ))}
        </div>
      ) : null}

      <div className="mt-5">
        {search.isPending && search.fetchStatus !== "idle" ? (
          <ResultsSkeleton />
        ) : search.isError ? (
          <Empty className="min-h-[18rem] rounded-4xl border bg-surface/60">
            <EmptyHeader>
              <EmptyMedia variant="icon" className="size-12 rounded-2xl">
                <SearchXIcon className="size-6" />
              </EmptyMedia>
              <EmptyTitle>{t("search.errorTitle")}</EmptyTitle>
              <EmptyDescription>
                {t("search.errorDescription")}
              </EmptyDescription>
            </EmptyHeader>
            <Button onClick={() => void search.refetch()}>
              {t("common.retry")}
            </Button>
          </Empty>
        ) : items.length === 0 ? (
          <Empty className="min-h-[18rem] rounded-4xl border border-dashed bg-surface/60">
            <EmptyHeader>
              <EmptyMedia variant="icon" className="size-12 rounded-2xl">
                <SearchIcon className="size-6" />
              </EmptyMedia>
              <EmptyTitle>{t("search.noResultsTitle")}</EmptyTitle>
              <EmptyDescription>
                {t("search.noResultsDescription")}
              </EmptyDescription>
            </EmptyHeader>
            {folder ? (
              <Button
                variant="secondary"
                onClick={() => setScope("all", folder)}
              >
                {t("search.searchEverywhere")}
              </Button>
            ) : null}
          </Empty>
        ) : visible.length === 0 ? (
          <p className="rounded-3xl bg-surface px-5 py-10 text-center text-sm text-muted-foreground">
            {t("search.noFilteredResults")}
          </p>
        ) : (
          <ItemRowGroup>
            {visible.map((item, index) => (
              <ResultRow
                key={item.key}
                item={item}
                query={query}
                siblings={visible}
                index={index}
              />
            ))}
          </ItemRowGroup>
        )}
        <div ref={setSentinel} aria-hidden className="h-px" />
        {isFetchingNextPage ? (
          <p className="mt-4 flex items-center justify-center gap-2 text-[0.8125rem] text-muted-foreground">
            <Spinner className="size-3.5" />
            {t("search.loadingMore")}
          </p>
        ) : search.isSuccess && items.length > 0 && !hasNextPage ? (
          <p className="mt-5 text-center text-xs text-muted-foreground/80">
            {t("search.endOfResults")}
          </p>
        ) : null}
      </div>
    </div>
  )
}

/** The query box; typing refines the results (debounced, the URL follows). */
function SearchField({
  query,
  onCommit,
}: {
  query: string
  onCommit: (query: string) => void
}) {
  const t = useT()
  const [value, setValue] = React.useState(query)
  // Follow the URL when it changes from elsewhere (⌘K "See all"), not when it echoes our typing.
  const [seen, setSeen] = React.useState(query)
  if (query !== seen) {
    setSeen(query)
    if (query !== value.trim()) setValue(query)
  }
  const timer = React.useRef<number | undefined>(undefined)
  React.useEffect(() => () => window.clearTimeout(timer.current), [])

  const change = (next: string) => {
    setValue(next)
    window.clearTimeout(timer.current)
    if (next.trim())
      timer.current = window.setTimeout(() => onCommit(next.trim()), 320)
  }

  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault()
        window.clearTimeout(timer.current)
        onCommit(value.trim())
      }}
      className="group/search relative"
    >
      <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-[1.125rem] -translate-y-1/2 text-muted-foreground transition-colors group-focus-within/search:text-foreground" />
      <input
        type="search"
        value={value}
        onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && value) {
            event.preventDefault()
            change("")
          }
        }}
        placeholder={t("search.placeholder")}
        aria-label={t("search.placeholder")}
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        className={cn(
          "h-12 w-full rounded-full bg-surface pr-14 pl-11 text-[0.9375rem] shadow-card ring-1 ring-foreground/[0.06] transition-shadow duration-150 outline-none",
          "placeholder:text-muted-foreground focus:ring-2 focus:ring-ring/40 dark:ring-foreground/[0.1] [&::-webkit-search-cancel-button]:hidden"
        )}
      />
      <div className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1">
        {value ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("search.clear")}
            onClick={() => onCommit("")}
          >
            <XIcon />
          </Button>
        ) : null}
      </div>
    </form>
  )
}

const ResultRow = React.memo(function ResultRow({
  item,
  query,
  siblings,
  index,
}: {
  item: ListItem
  query: string
  siblings: readonly ListItem[]
  index: number
}) {
  const t = useT()
  const locale = useLocale()
  const meta = item.isDir
    ? t("search.folder")
    : [
        formatBytes(item.size, locale),
        formatRelativeTime(item.uploaded, locale),
      ]
        .filter(Boolean)
        .join(" · ")
  const open = React.useCallback(
    (target: ListItem, origin: HTMLElement) =>
      openItem(target, { siblings, origin }),
    [siblings]
  )
  return (
    <ItemRow
      item={item}
      index={index}
      meta={meta}
      onOpen={open}
      title={<Highlight text={item.name} query={query} />}
    />
  )
})

function ResultsSkeleton() {
  return (
    <div aria-hidden className="space-y-1 rounded-[1.75rem] bg-surface p-1.5">
      {Array.from({ length: 7 }, (_, index) => (
        <div key={index} className="flex items-center gap-3.5 px-2 py-2">
          <Skeleton className="size-11 rounded-xl" />
          <div className="flex-1 space-y-2">
            <Skeleton
              className="h-3.5 rounded-full"
              style={{ width: `${34 + ((index * 23) % 36)}%` }}
            />
            <Skeleton className="h-3 w-1/4 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  )
}
