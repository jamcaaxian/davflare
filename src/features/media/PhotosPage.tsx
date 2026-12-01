import * as React from "react"
import type { ListItem } from "@shared/api"
import {
  CheckCircle2Icon,
  CloudOffIcon,
  ImagesIcon,
  RotateCwIcon,
  UploadIcon,
  XIcon,
} from "lucide-react"

import {
  PageActions,
  PageBreadcrumb,
  useDocumentTitle,
} from "@/components/page-chrome"
import { useScrollContainer } from "@/components/scroll-container"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { SelectionBar } from "@/features/files"
import { openUploadPicker } from "@/features/transfers"
import type { FileActionContext } from "@/lib/file-actions"
import { formatNumber } from "@/lib/format"
import { useLocale, useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { Timeline } from "./photos/Timeline"
import { usePhotos } from "./photos/use-photos"

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      !!target.closest("input, textarea, select, [contenteditable='true']"))
  )
}

function overlayOpen(): boolean {
  return !!document.querySelector(
    "[role='dialog'],[role='menu'],[data-slot='alert-dialog-content'],[data-slot='drawer-content']"
  )
}

/** Skeleton of a justified day while the first page arrives. */
function TimelineSkeleton() {
  const rows = [
    [1.5, 0.75, 1.33, 1.5],
    [1, 1.78, 0.8],
    [1.33, 1.33, 0.75, 1.2],
  ]
  return (
    <div aria-hidden className="space-y-8">
      {[0, 1].map((block) => (
        <div key={block} className="space-y-3">
          <Skeleton className="h-6 w-40 rounded-full" />
          <Skeleton className="h-4 w-28 rounded-full" />
          {rows.map((row, index) => (
            <div key={index} className="flex gap-1.5">
              {row.map((aspect, i) => (
                <Skeleton
                  key={i}
                  className="h-36 rounded-[10px] sm:h-52"
                  style={{ flexGrow: aspect, flexBasis: 0 }}
                />
              ))}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

/**
 * Photos: every photo and video in the drive on one timeline (months, days, justified rows),
 * with a month rail, selection and the registry's actions.
 */
export function PhotosPage() {
  const t = useT()
  const locale = useLocale()
  const scroller = useScrollContainer()
  const photos = usePhotos()
  const [rawSelected, setSelected] = React.useState<ReadonlySet<string>>(
    () => new Set()
  )
  const [selectMode, setSelectMode] = React.useState(false)
  const [ordered, setOrdered] = React.useState<readonly ListItem[]>([])
  useDocumentTitle(t("media.photosTitle"))

  // Keys that left the timeline (trashed, moved…) drop out of the selection.
  const selected = React.useMemo<ReadonlySet<string>>(() => {
    if (rawSelected.size === 0) return rawSelected
    const present = new Set(photos.items.map((item) => item.key))
    const kept = [...rawSelected].filter((key) => present.has(key))
    return kept.length === rawSelected.size ? rawSelected : new Set(kept)
  }, [photos.items, rawSelected])

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isEditable(event.target) || overlayOpen())
        return
      if (event.key === "Escape" && (selected.size > 0 || selectMode)) {
        event.preventDefault()
        setSelected(new Set())
        setSelectMode(false)
      } else if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "a" &&
        ordered.length
      ) {
        event.preventDefault()
        setSelected(new Set(ordered.map((item) => item.key)))
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [selected.size, selectMode, ordered])

  const selectedItems = React.useMemo(
    () => ordered.filter((item) => selected.has(item.key)),
    [ordered, selected]
  )
  const selectionCtx = React.useMemo<FileActionContext>(
    () => ({ folder: "", items: selectedItems, surface: "selection" }),
    [selectedItems]
  )
  const count = photos.items.length
  const selecting = selectMode || selected.size > 0

  return (
    <div className="mx-auto w-full max-w-[112rem] px-4 pt-6 pb-28 sm:px-6 md:pt-10 md:pb-16 lg:px-10">
      <PageBreadcrumb>
        <span className="truncate text-[0.9375rem] font-semibold tracking-tight">
          {t("media.photosTitle")}
        </span>
      </PageBreadcrumb>
      {count > 0 ? (
        <PageActions>
          <Button
            variant={selecting ? "secondary" : "ghost"}
            size="sm"
            className="h-8"
            onClick={() => {
              if (selecting) {
                setSelected(new Set())
                setSelectMode(false)
              } else setSelectMode(true)
            }}
          >
            {selecting ? (
              <XIcon data-icon="inline-start" />
            ) : (
              <CheckCircle2Icon data-icon="inline-start" />
            )}
            {selecting ? t("common.cancel") : t("media.selectPhoto")}
          </Button>
        </PageActions>
      ) : null}

      <header className="mb-2 flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <div className="min-w-0 space-y-1.5">
          <h1 className="text-display">{t("media.photosTitle")}</h1>
          <p
            className="numeric text-[0.9375rem] text-muted-foreground"
            aria-live="polite"
          >
            {photos.isPending
              ? t("common.loading")
              : !photos.isComplete
                ? t("media.photosScanning", {
                    count: formatNumber(count, locale),
                  })
                : count > 0
                  ? t("media.photosCount", {
                      count: formatNumber(count, locale),
                    })
                  : t("media.photosDescription")}
          </p>
        </div>
      </header>

      {photos.isPending ? (
        <div className="mt-8">
          <TimelineSkeleton />
        </div>
      ) : photos.isError ? (
        <Empty className="mt-8 min-h-[24rem] rounded-4xl border bg-surface/60">
          <EmptyHeader>
            <EmptyMedia variant="icon" className="size-12 rounded-2xl">
              <CloudOffIcon className="size-6" />
            </EmptyMedia>
            <EmptyTitle>{t("media.errorTitle")}</EmptyTitle>
            <EmptyDescription>{t("media.errorDescription")}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={() => void photos.refetch()}>
              <RotateCwIcon data-icon="inline-start" />
              {t("common.retry")}
            </Button>
          </EmptyContent>
        </Empty>
      ) : count === 0 && photos.isComplete ? (
        <Empty className="mt-8 min-h-[26rem] rounded-4xl border border-dashed bg-surface/60">
          <EmptyHeader>
            <EmptyMedia className="mb-4">
              <div className="relative h-20 w-28">
                <span className="absolute top-2 left-1 h-16 w-14 -rotate-[8deg] rounded-2xl bg-kind-image/15 ring-1 ring-kind-image/20" />
                <span className="absolute top-1 right-1 h-16 w-14 rotate-[7deg] rounded-2xl bg-kind-video/15 ring-1 ring-kind-video/20" />
                <span className="absolute inset-x-6 top-0 flex h-[4.5rem] items-center justify-center rounded-2xl bg-background shadow-float ring-1 ring-foreground/[0.06]">
                  <ImagesIcon
                    className="size-7 text-kind-image"
                    strokeWidth={1.6}
                  />
                </span>
              </div>
            </EmptyMedia>
            <EmptyTitle>{t("media.emptyTitle")}</EmptyTitle>
            <EmptyDescription>{t("media.emptyDescription")}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={() => openUploadPicker({ folder: "" })}>
              <UploadIcon data-icon="inline-start" />
              {t("media.uploadPhotos")}
            </Button>
          </EmptyContent>
        </Empty>
      ) : scroller ? (
        <div className={cn("hover-device:sm:pr-6 hover-device:lg:pr-2")}>
          <Timeline
            items={photos.items}
            scroller={scroller}
            selected={selected}
            selecting={selecting}
            onSelectedChange={setSelected}
            onLayout={setOrdered}
          />
        </div>
      ) : null}

      <SelectionBar
        ctx={selectionCtx}
        total={count}
        onClear={() => {
          setSelected(new Set())
          setSelectMode(false)
        }}
        onSelectAll={() =>
          setSelected(new Set(ordered.map((item) => item.key)))
        }
      />
    </div>
  )
}
