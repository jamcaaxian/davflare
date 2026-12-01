import { Link } from "@tanstack/react-router"
import {
  CloudOffIcon,
  FolderSearchIcon,
  RotateCwIcon,
  UploadIcon,
} from "lucide-react"

import { Button, buttonVariants } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { openUploadPicker } from "@/features/transfers"
import { useElementSize } from "@/hooks/use-element-size"
import { isApiError } from "@/lib/api"
import { useT } from "@/lib/i18n"
import type { Density, ViewMode } from "@/lib/prefs"
import { cn } from "@/lib/utils"

import { FolderGlyph } from "./FileIcon"
import { gridMetrics } from "./FileGrid"

export function FolderEmpty({ folder }: { folder: string }) {
  const t = useT()
  return (
    <Empty className="mt-6 min-h-[24rem] rounded-4xl border border-dashed bg-surface/60">
      <EmptyHeader>
        <EmptyMedia className="mb-3">
          <div className="relative">
            <FolderGlyph className="w-20 drop-shadow-[0_10px_18px_oklch(0.45_0.12_248/0.2)]" />
          </div>
        </EmptyMedia>
        <EmptyTitle>{t("files.emptyTitle")}</EmptyTitle>
        <EmptyDescription>{t("files.emptyDescription")}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button onClick={() => openUploadPicker({ folder })}>
          <UploadIcon data-icon="inline-start" />
          {t("transfers.uploadFiles")}
        </Button>
      </EmptyContent>
    </Empty>
  )
}

/** Errors never masquerade as an empty folder. */
export function FolderError({
  error,
  onRetry,
}: {
  error: unknown
  onRetry: () => void
}) {
  const t = useT()
  const notFound = isApiError(error) && error.status === 404
  const offline = isApiError(error) && error.isNetwork
  const Icon = notFound ? FolderSearchIcon : CloudOffIcon
  return (
    <Empty className="mt-6 min-h-[24rem] rounded-4xl border bg-surface/60">
      <EmptyHeader>
        <EmptyMedia variant="icon" className="size-12 rounded-2xl">
          <Icon className="size-6" />
        </EmptyMedia>
        <EmptyTitle>
          {notFound ? t("files.notFoundTitle") : t("files.errorTitle")}
        </EmptyTitle>
        <EmptyDescription>
          {notFound
            ? t("files.notFoundDescription")
            : offline
              ? t("common.networkError")
              : t("files.errorDescription")}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="flex-row justify-center">
        {notFound ? (
          <Link
            to="/files/$"
            params={{ _splat: "" }}
            className={buttonVariants()}
          >
            {t("files.goToRoot")}
          </Link>
        ) : (
          <Button onClick={onRetry}>
            <RotateCwIcon data-icon="inline-start" />
            {t("common.retry")}
          </Button>
        )}
      </EmptyContent>
    </Empty>
  )
}

export function FolderSkeleton({
  view,
  density,
}: {
  view: ViewMode
  density: Density
}) {
  const [ref, { width }] = useElementSize<HTMLDivElement>()
  if (view === "list") {
    return (
      <div ref={ref} className="mt-3 space-y-1" aria-hidden>
        {Array.from({ length: 10 }, (_, index) => (
          <div key={index} className="flex h-12 items-center gap-3 px-2">
            <Skeleton className="size-5 rounded-md" />
            <Skeleton
              className="h-3.5 rounded-full"
              style={{ width: `${30 + ((index * 37) % 40)}%` }}
            />
            <Skeleton className="ml-auto h-3 w-14 rounded-full" />
          </div>
        ))}
      </div>
    )
  }
  const { columns, columnGap, rowGap } = gridMetrics(width || 960, density)
  return (
    <div
      ref={ref}
      aria-hidden
      className="grid"
      style={{
        gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
        columnGap,
        rowGap,
      }}
    >
      {Array.from({ length: columns * 3 }, (_, index) => (
        <div
          key={index}
          className={cn(
            "flex flex-col gap-2.5 p-1.5",
            index > columns * 2 && "opacity-60"
          )}
        >
          <Skeleton className="aspect-square w-full rounded-2xl" />
          <Skeleton className="mx-1 h-3.5 w-3/4 rounded-full" />
          <Skeleton className="mx-1 h-3 w-1/2 rounded-full" />
        </div>
      ))}
    </div>
  )
}
