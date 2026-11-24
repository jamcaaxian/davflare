import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import type { ListItem } from "@shared/api"
import { encodeKeyForUrl, parentKey } from "@shared/paths"
import { ApertureIcon, CameraIcon, CheckIcon, CopyIcon, FolderIcon, MapPinIcon, XIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { KIND_LABELS } from "@/features/files"
import { apiFetch } from "@/lib/api"
import { fileKind } from "@/lib/file-kind"
import { formatBytes, formatNumber } from "@/lib/format"
import { intlLocale } from "@/lib/i18n/core"
import { useLocale, useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { formatDuration } from "../components/PhotoGrid"
import { readExif, type RawExif } from "../lib/exif"
import { IMAGE_HEADER_BYTES, imageSize, type PixelSize } from "../lib/image-size"
import { mediaKind, previewKind } from "../lib/kinds"
import { hasCameraDetails, photoDetails } from "../lib/photo-details"

/** EXIF and pixel size from the first 256 KB of the file (one Range request). */
async function readHeader(key: string, signal?: AbortSignal): Promise<{ exif: RawExif | null; size: PixelSize | null }> {
  const response = await apiFetch(`/webdav/${encodeKeyForUrl(key)}`, {
    signal,
    headers: { Accept: "*/*", Range: `bytes=0-${IMAGE_HEADER_BYTES - 1}` },
  })
  // A server that ignores Range streams the whole file: stop after the header.
  const reader = response.body?.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  while (reader && length < IMAGE_HEADER_BYTES) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    length += value.length
  }
  void reader?.cancel().catch(() => undefined)
  const bytes = new Uint8Array(Math.min(length, IMAGE_HEADER_BYTES))
  let offset = 0
  for (const chunk of chunks) {
    const part = chunk.subarray(0, Math.max(0, bytes.length - offset))
    bytes.set(part, offset)
    offset += part.length
  }
  const exif = await readExif(bytes)
  return { exif, size: imageSize(bytes) }
}

/** Capture time as recorded by the camera (its wall clock), plus the zone label when known. */
function capturedAt(taken: string): { date: Date; zone?: string } {
  const offset = /([+-])(\d{2}):(\d{2})$/.exec(taken)
  if (!offset) return { date: new Date(taken) }
  const hours = Number(offset[2])
  const minutes = Number(offset[3])
  const zone = `GMT${offset[1]}${hours}${minutes ? `:${offset[3]}` : ""}`
  return { date: new Date(taken.slice(0, -6)), zone }
}

function Row({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-start justify-between gap-4 py-2.5 text-[0.8125rem]", className)}>
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="numeric min-w-0 text-right font-medium break-words">{children}</dd>
    </div>
  )
}

function CopyButton({ text, label, done }: { text: string; label: string; done: string }) {
  const [copied, setCopied] = React.useState(false)
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={label}
            className="-my-1 text-muted-foreground"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(text)
                setCopied(true)
                toast.success(done)
                setTimeout(() => setCopied(false), 1500)
              } catch {
                // Clipboard denied: nothing to do.
              }
            }}
          />
        }
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/**
 * Details beside (desktop) or under (phone) the stage: when it was taken, the camera and exposure,
 * the file itself and where it lives. EXIF comes straight from the file header.
 */
export function InfoPanel({
  item,
  onClose,
  onShowInFolder,
}: {
  item: ListItem
  onClose: () => void
  onShowInFolder: (item: ListItem) => void
}) {
  const t = useT()
  const locale = useLocale()
  const isImage = previewKind(item) === "image"
  const header = useQuery({
    queryKey: ["exif", item.key, item.etag],
    queryFn: ({ signal }) => readHeader(item.key, signal),
    enabled: isImage,
    staleTime: Infinity,
    gcTime: 10 * 60_000,
    retry: false,
  })
  const details = photoDetails(header.data?.exif ?? null, header.data?.size ?? null, item.media)
  const loading = isImage && header.isPending
  const kind = fileKind(item)
  const folder = parentKey(item.key)
  const fmt = intlLocale(locale)

  const when = details.taken ? capturedAt(details.taken) : item.mtime || item.uploaded ? { date: new Date((item.mtime ?? item.uploaded)!) } : null
  const whenValid = when && !Number.isNaN(when.date.getTime()) ? when : null
  const ext = item.name.includes(".") ? item.name.slice(item.name.lastIndexOf(".") + 1).toUpperCase() : ""

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 pr-3 pl-5">
        <h2 className="text-[0.9375rem] font-semibold tracking-tight">{t("media.infoTitle")}</h2>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={t("media.closeInfo")}>
          <XIcon />
        </Button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 pb-8">
        {whenValid ? (
          <section>
            <p className="text-xs font-medium text-muted-foreground">{details.taken ? t("media.taken") : t("media.modifiedAt")}</p>
            <p className="mt-1 text-lg leading-snug font-semibold tracking-tight">
              {new Intl.DateTimeFormat(fmt, { dateStyle: "full" }).format(whenValid.date)}
            </p>
            <p className="numeric mt-0.5 text-sm text-muted-foreground">
              {new Intl.DateTimeFormat(fmt, { timeStyle: "short" }).format(whenValid.date)}
              {whenValid.zone ? ` · ${whenValid.zone}` : ""}
            </p>
          </section>
        ) : null}

        {isImage ? (
          loading ? (
            <div className="space-y-3 rounded-3xl bg-muted/60 p-4">
              <Skeleton className="h-4 w-2/3 rounded-full" />
              <Skeleton className="h-3 w-1/2 rounded-full" />
              <Skeleton className="mt-4 h-8 w-full rounded-2xl" />
            </div>
          ) : hasCameraDetails(details) ? (
            <section className="overflow-hidden rounded-3xl bg-muted/60">
              <div className="flex items-start gap-3 p-4">
                <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-2xl bg-background text-foreground shadow-card">
                  <CameraIcon className="size-[1.125rem]" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{details.camera ?? t("media.camera")}</p>
                  {details.lens ? <p className="mt-0.5 text-[0.8125rem] break-words text-muted-foreground">{details.lens}</p> : null}
                </div>
              </div>
              <dl className="grid grid-cols-4 border-t border-foreground/[0.06] text-center">
                {(
                  [
                    [t("media.aperture"), details.aperture],
                    [t("media.shutter"), details.shutter],
                    ["ISO", details.iso?.replace(/^ISO /, "")],
                    [t("media.focalLength"), details.focalLength?.replace(/ \(.*\)$/, "")],
                  ] as const
                ).map(([label, value], index) => (
                  <div key={label} className={cn("px-1 py-3", index > 0 && "border-l border-foreground/[0.06]")}>
                    <dt className="text-[0.6875rem] text-muted-foreground">{label}</dt>
                    <dd className="numeric mt-0.5 truncate text-[0.8125rem] font-semibold">{value ?? "—"}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : (
            <p className="flex items-center gap-2 rounded-3xl bg-muted/60 px-4 py-3.5 text-[0.8125rem] text-muted-foreground">
              <ApertureIcon className="size-4 shrink-0" />
              {t("media.noCamera")}
            </p>
          )
        ) : null}

        <section className="rounded-3xl bg-muted/60 px-4 py-1.5">
          <p className="pt-2.5 pb-1 text-sm font-semibold break-all">{item.name}</p>
          <dl className="divide-y divide-foreground/[0.06]">
            {details.width && details.height ? (
              <Row label={t("media.dimensions")}>
                {formatNumber(details.width, locale)} × {formatNumber(details.height, locale)}
                {details.megapixels ? <span className="text-muted-foreground"> · {details.megapixels}</span> : null}
              </Row>
            ) : null}
            {mediaKind(item) === "video" && item.media?.durationMs ? (
              <Row label={t("media.duration")}>{formatDuration(item.media.durationMs)}</Row>
            ) : null}
            <Row label={t("common.size")}>{formatBytes(item.size, locale)}</Row>
            <Row label={t("common.kind")}>
              {t(KIND_LABELS[kind])}
              {ext ? <span className="text-muted-foreground"> · {ext}</span> : null}
            </Row>
            {details.focalLength?.includes("(") ? <Row label={t("media.focalLength")}>{details.focalLength}</Row> : null}
            {details.taken && item.mtime ? (
              <Row label={t("media.modifiedAt")}>
                {new Intl.DateTimeFormat(fmt, { dateStyle: "medium", timeStyle: "short" }).format(new Date(item.mtime))}
              </Row>
            ) : null}
            {item.uploaded ? (
              <Row label={t("media.uploadedAt")}>
                {new Intl.DateTimeFormat(fmt, { dateStyle: "medium", timeStyle: "short" }).format(new Date(item.uploaded))}
              </Row>
            ) : null}
          </dl>
        </section>

        {details.gps ? (
          <section className="flex items-center gap-3 rounded-3xl bg-muted/60 px-4 py-3.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-background text-kind-pdf shadow-card">
              <MapPinIcon className="size-[1.125rem]" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs text-muted-foreground">{t("media.location")}</p>
              <p className="numeric truncate text-[0.8125rem] font-medium">{details.gps.text}</p>
            </div>
            <CopyButton
              text={`${details.gps.lat}, ${details.gps.lng}`}
              label={t("media.copyCoordinates")}
              done={t("media.coordinatesCopied")}
            />
          </section>
        ) : null}

        <button
          type="button"
          onClick={() => onShowInFolder(item)}
          className="flex w-full items-center gap-3 rounded-3xl bg-muted/60 px-4 py-3.5 text-left transition-colors duration-150 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/40"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-background text-kind-folder shadow-card">
            <FolderIcon className="size-[1.125rem]" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-xs text-muted-foreground">{t("media.folder")}</span>
            <span className="block truncate text-[0.8125rem] font-medium">{folder ? `/${folder}` : t("files.root")}</span>
          </span>
          <span className="shrink-0 text-xs font-medium text-brand-strong">{t("media.showInFolder")}</span>
        </button>
      </div>
    </div>
  )
}
