import * as React from "react"
import { useNavigate } from "@tanstack/react-router"
import {
  ArrowDownIcon,
  CheckIcon,
  FolderOpenIcon,
  PauseIcon,
  PlayIcon,
  RotateCwIcon,
  XIcon,
} from "lucide-react"
import { basename } from "@shared/paths"

import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { FileIcon } from "@/features/files"
import { formatBytes } from "@/lib/format"
import { useLocale, useT, type Locale, type Translate } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import type { TransferView } from "../engine/types"
import { formatSpeed, transferErrorMessage } from "../format"
import {
  getTransferFile,
  setTransfersPanelOpen,
  transferEngine,
  useTransfersState,
} from "../transfers"

export const ROW_HEIGHT = 64

/** Decoding a huge original for a 40 px thumbnail is wasteful; such files show their icon. */
const PREVIEW_MAX_BYTES = 25 * 1024 * 1024

function useLocalPreview(task: TransferView | undefined): string | null {
  const id = task?.id
  const eligible = Boolean(
    task?.hasLocalFile &&
    task.contentType.startsWith("image/") &&
    task.bytesTotal <= PREVIEW_MAX_BYTES
  )
  const file = React.useMemo(
    () => (eligible && id ? getTransferFile(id) : undefined),
    [eligible, id]
  )
  const url = React.useMemo(
    () => (file ? URL.createObjectURL(file) : null),
    [file]
  )
  React.useEffect(
    () => (url ? () => URL.revokeObjectURL(url) : undefined),
    [url]
  )
  return url
}

function folderLabel(folder: string, t: Translate): string {
  return folder ? basename(folder) : t("transfers.rootFolder")
}

function describe(task: TransferView, t: Translate, locale: Locale): string {
  const size = formatBytes(task.bytesTotal, locale)
  const progress = t("transfers.progress", {
    done: formatBytes(task.bytesDone, locale),
    total: size,
  })
  switch (task.status) {
    case "running": {
      if (task.kind === "download" && task.mode === "browser")
        return t("transfers.statusQueued")
      if (task.retries > 0 && task.speed === 0)
        return t("transfers.statusRetrying")
      const parts = [
        task.bytesTotal > 0 ? progress : formatBytes(task.bytesDone, locale),
      ]
      if (task.speed > 0) parts.push(formatSpeed(task.speed, locale, t))
      return parts.join(" · ")
    }
    case "queued":
      return size
        ? `${t("transfers.statusQueued")} · ${size}`
        : t("transfers.statusQueued")
    case "paused":
      return `${t("transfers.statusPaused")} · ${progress}`
    case "failed":
      return transferErrorMessage(task.error, t)
    case "canceled":
      return t("transfers.statusCanceled")
    case "completed":
      if (task.kind === "upload") {
        return `${t("transfers.uploadedTo", { folder: folderLabel(task.folder, t) })} · ${size}`
      }
      return task.mode === "browser"
        ? t("transfers.handedToBrowser")
        : `${t("transfers.downloaded")} · ${size}`
  }
}

function StatusBadge({ task }: { task: TransferView }) {
  let content: React.ReactNode = null
  let tone = ""
  if (task.status === "completed") {
    content = <CheckIcon className="size-2.5" strokeWidth={3} />
    tone = "bg-brand text-brand-foreground"
  } else if (task.status === "failed") {
    content = <span className="text-[0.625rem] leading-none font-bold">!</span>
    tone = "bg-destructive text-white"
  } else if (task.status === "paused") {
    content = <PauseIcon className="size-2.5 fill-current" strokeWidth={0} />
    tone = "bg-muted-foreground text-background"
  } else if (task.kind === "download") {
    content = <ArrowDownIcon className="size-2.5" strokeWidth={3} />
    tone = "bg-foreground text-background"
  }
  if (!content) return null
  return (
    <span
      className={cn(
        "absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full ring-2 ring-popover",
        tone
      )}
    >
      {content}
    </span>
  )
}

function Thumb({ task }: { task: TransferView }) {
  const preview = useLocalPreview(task)
  const [broken, setBroken] = React.useState(false)
  return (
    <span className="relative shrink-0">
      <span
        className={cn(
          "flex size-10 items-center justify-center overflow-hidden rounded-xl bg-tile",
          task.status === "canceled" && "opacity-50"
        )}
      >
        {preview && !broken ? (
          <img
            src={preview}
            alt=""
            draggable={false}
            decoding="async"
            onError={() => setBroken(true)}
            className="size-full object-cover"
          />
        ) : (
          <FileIcon
            item={{ name: task.name, contentType: task.contentType }}
            className="size-5"
          />
        )}
      </span>
      <StatusBadge task={task} />
    </span>
  )
}

function RowButton({
  label,
  onClick,
  children,
  emphasis,
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
  emphasis?: boolean
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={label}
            onClick={onClick}
            className={cn(
              "text-muted-foreground hover:text-foreground",
              emphasis && "text-foreground"
            )}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

function RowActions({
  task,
  onOpenFolder,
}: {
  task: TransferView
  onOpenFolder: () => void
}) {
  const t = useT()
  const buttons: React.ReactNode[] = []
  const active = task.status === "running" || task.status === "queued"
  if (task.kind === "upload" && active) {
    buttons.push(
      <RowButton
        key="pause"
        label={t("transfers.pause")}
        onClick={() => transferEngine.pause(task.id)}
      >
        <PauseIcon />
      </RowButton>
    )
  }
  if (task.status === "paused") {
    buttons.push(
      <RowButton
        key="resume"
        label={t("transfers.resume")}
        onClick={() => transferEngine.resume(task.id)}
        emphasis
      >
        <PlayIcon />
      </RowButton>
    )
  }
  if (task.status === "failed" && task.kind === "upload") {
    buttons.push(
      <RowButton
        key="retry"
        label={t("transfers.retry")}
        onClick={() => transferEngine.retry(task.id)}
        emphasis
      >
        <RotateCwIcon />
      </RowButton>
    )
  }
  if (task.status === "completed" && task.kind === "upload") {
    buttons.push(
      <RowButton
        key="open"
        label={t("transfers.openFolder")}
        onClick={onOpenFolder}
      >
        <FolderOpenIcon />
      </RowButton>
    )
  }
  const removable =
    task.status === "completed" ||
    task.status === "canceled" ||
    task.status === "failed"
  const cancelable = active || task.status === "paused"
  if (
    removable ||
    (cancelable && !(task.kind === "download" && task.mode === "browser"))
  ) {
    buttons.push(
      <RowButton
        key="close"
        label={removable ? t("transfers.remove") : t("transfers.cancel")}
        onClick={() =>
          removable
            ? transferEngine.remove(task.id)
            : transferEngine.cancel(task.id)
        }
      >
        <XIcon />
      </RowButton>
    )
  }
  return (
    <div
      className={cn(
        "flex shrink-0 items-center gap-0.5 transition-opacity duration-150",
        task.status !== "failed" &&
          task.status !== "paused" &&
          "hover-device:opacity-0 hover-device:group-focus-within/row:opacity-100 hover-device:group-hover/row:opacity-100"
      )}
    >
      {buttons}
    </div>
  )
}

/** One transfer. Subscribes to its own snapshot only, so siblings do not re-render on progress. */
export const TransferRow = React.memo(function TransferRow({
  id,
}: {
  id: string
}) {
  const task = useTransfersState((state) => state.tasks[id])
  const t = useT()
  const locale = useLocale()
  const navigate = useNavigate()
  if (!task) return null

  const showBar =
    task.status === "running" ||
    task.status === "queued" ||
    task.status === "paused"
  const ratio =
    task.bytesTotal > 0 ? Math.min(1, task.bytesDone / task.bytesTotal) : 0
  const openFolder = () => {
    setTransfersPanelOpen(false)
    void navigate({ to: "/files/$", params: { _splat: task.folder } })
  }

  return (
    <div
      role="listitem"
      className="group/row flex h-full items-center gap-3 rounded-2xl px-2.5 transition-colors focus-within:bg-muted/60 hover-device:hover:bg-muted/60"
    >
      <Thumb task={task} />
      <div className="min-w-0 flex-1">
        <div
          className="truncate text-[0.8125rem] leading-5 font-medium"
          title={task.name}
        >
          {task.name}
        </div>
        {showBar ? (
          <div
            className="mt-1 h-1 overflow-hidden rounded-full bg-foreground/[0.07]"
            role="progressbar"
            aria-label={task.name}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(ratio * 100)}
          >
            <div
              className={cn(
                "h-full rounded-full transition-[width] duration-300 ease-out-strong motion-reduce:transition-none",
                task.status === "paused"
                  ? "bg-muted-foreground/50"
                  : "bg-brand",
                task.status === "queued" && "bg-foreground/15"
              )}
              style={{
                width: `${Math.max(task.status === "queued" ? 0 : 2, ratio * 100)}%`,
              }}
            />
          </div>
        ) : null}
        <div
          className={cn(
            "mt-0.5 truncate numeric text-xs leading-4 text-muted-foreground",
            task.status === "failed" && "text-destructive"
          )}
        >
          {describe(task, t, locale)}
        </div>
      </div>
      <RowActions task={task} onOpenFolder={openFolder} />
    </div>
  )
})
