import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import {
  ImagePlusIcon,
  ImageUpIcon,
  Settings2Icon,
  TriangleAlertIcon,
  Trash2Icon,
} from "lucide-react"
import { toast } from "sonner"
import { IMAGE_MAX_BYTES, type HostedImage } from "@shared/api"

import { ConfirmDialog } from "@/components/confirm-dialog"
import { PageContainer, PageHeader } from "@/components/page"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { isApiError } from "@/lib/api"
import { formatBytes } from "@/lib/format"
import { useLocale, useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { imagesQueryOptions, useDeleteImage } from "./api"
import { ImageTile } from "./components/ImageTile"
import { UploadList } from "./components/UploadList"
import { useImageUploads } from "./hooks/use-image-uploads"

/** `/images`: the image host — drop to upload, copy a link in the format you need. */
export function ImagesPage() {
  const t = useT()
  const locale = useLocale()
  const query = useQuery(imagesQueryOptions())
  const remove = useDeleteImage()
  const { entries, add, retry, dismiss } = useImageUploads()
  const [dragging, setDragging] = React.useState(false)
  const [deleting, setDeleting] = React.useState<HostedImage | null>(null)
  const input = React.useRef<HTMLInputElement>(null)
  const dragDepth = React.useRef(0)

  // Pasted screenshots / copied images upload too.
  React.useEffect(() => {
    function onPaste(event: ClipboardEvent) {
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.isContentEditable || /^(INPUT|TEXTAREA)$/.test(target.tagName))
      )
        return
      const files = Array.from(event.clipboardData?.files ?? [])
      if (files.length > 0) add(files)
    }
    window.addEventListener("paste", onPaste)
    return () => window.removeEventListener("paste", onPaste)
  }, [add])

  const hasFiles = (event: React.DragEvent) =>
    Array.from(event.dataTransfer.types).includes("Files")
  const dropHandlers = {
    onDragEnter: (event: React.DragEvent) => {
      if (!hasFiles(event)) return
      dragDepth.current++
      setDragging(true)
    },
    onDragOver: (event: React.DragEvent) => {
      if (hasFiles(event)) event.preventDefault()
    },
    onDragLeave: (event: React.DragEvent) => {
      if (!hasFiles(event)) return
      dragDepth.current = Math.max(0, dragDepth.current - 1)
      if (dragDepth.current === 0) setDragging(false)
    },
    onDrop: (event: React.DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      dragDepth.current = 0
      setDragging(false)
      add(Array.from(event.dataTransfer.files))
    },
  }

  const data = query.data
  const disabled = isApiError(query.error) && query.error.status === 404
  const images = data?.images ?? []

  return (
    <PageContainer className="min-h-full" {...dropHandlers}>
      <PageHeader
        title={t("images.title")}
        description={t("images.description")}
        actions={
          !disabled ? (
            <Button onClick={() => input.current?.click()}>
              <ImagePlusIcon data-icon="inline-start" />
              {t("images.upload")}
            </Button>
          ) : null
        }
      />
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        data-testid="image-input"
        onChange={(event) => {
          add(Array.from(event.target.files ?? []))
          event.target.value = ""
        }}
      />

      {data && data.sitesHost === null ? (
        <Alert className="mb-6 rounded-3xl border-warning/30 bg-warning/10">
          <TriangleAlertIcon />
          <AlertTitle>{t("images.setupTitle")}</AlertTitle>
          <AlertDescription>{t("images.setupBody")}</AlertDescription>
        </Alert>
      ) : null}

      {!disabled ? (
        <button
          type="button"
          onClick={() => input.current?.click()}
          data-dragging={dragging || undefined}
          className={cn(
            "mb-6 flex w-full flex-col items-center gap-2 rounded-4xl border border-dashed bg-surface/60 px-6 py-8 text-center outline-none",
            "transition-[background-color,border-color,transform] duration-200 ease-out-strong",
            "focus-visible:ring-3 focus-visible:ring-ring/30 hover-device:hover:border-foreground/25 hover-device:hover:bg-surface",
            "data-dragging:scale-[1.005] data-dragging:border-brand data-dragging:bg-brand-soft"
          )}
        >
          <span className="flex size-11 items-center justify-center rounded-2xl bg-brand-soft text-brand-strong">
            <ImageUpIcon className="size-5" />
          </span>
          <span className="text-[0.9375rem] font-medium">
            {dragging ? t("images.dropRelease") : t("images.dropTitle")}
          </span>
          <span className="max-w-md text-[0.8125rem] text-pretty text-muted-foreground">
            {t("images.dropHint", {
              max: formatBytes(IMAGE_MAX_BYTES, locale),
            })}
          </span>
        </button>
      ) : null}

      <UploadList entries={entries} onRetry={retry} onDismiss={dismiss} />

      {query.isPending ? (
        <div className="columns-2 gap-4 md:columns-3 xl:columns-4" aria-busy>
          {[10, 14, 8, 12, 9, 13, 11, 8].map((height, index) => (
            <Skeleton
              key={index}
              className="mb-4 break-inside-avoid rounded-3xl"
              style={{ height: `${height * 1.1}rem` }}
            />
          ))}
        </div>
      ) : disabled ? (
        <Empty className="min-h-[18rem] rounded-4xl border border-dashed bg-surface/60">
          <EmptyHeader>
            <EmptyMedia
              variant="icon"
              className="size-12 rounded-2xl bg-muted text-muted-foreground"
            >
              <Settings2Icon className="size-6" />
            </EmptyMedia>
            <EmptyTitle>{t("images.disabledTitle")}</EmptyTitle>
            <EmptyDescription>{t("images.disabledBody")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : query.isError ? (
        <Empty className="min-h-[14rem] rounded-4xl border border-dashed bg-surface/60">
          <EmptyHeader>
            <EmptyTitle>{t("images.loadFailed")}</EmptyTitle>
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
      ) : images.length === 0 ? (
        entries.length === 0 ? (
          <p className="py-6 text-center text-[0.8125rem] text-muted-foreground">
            {t("images.emptyBody")}
          </p>
        ) : null
      ) : (
        <>
          <p className="mb-3 px-1 numeric text-[0.8125rem] text-muted-foreground">
            {t("images.count", { count: images.length })}
          </p>
          <ul className="columns-2 gap-4 md:columns-3 xl:columns-4">
            {images.map((image) => (
              <ImageTile key={image.id} image={image} onDelete={setDeleting} />
            ))}
          </ul>
        </>
      )}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(next) => (next ? undefined : setDeleting(null))}
        icon={<Trash2Icon />}
        title={t("images.deleteTitle")}
        description={t("images.deleteBody", { name: deleting?.name ?? "" })}
        confirmLabel={t("common.delete")}
        onConfirm={async () => {
          if (!deleting) return
          try {
            await remove.mutateAsync(deleting.id)
            toast.success(t("images.deleted"))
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
