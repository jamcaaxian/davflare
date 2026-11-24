import * as React from "react"
import { useQueryClient } from "@tanstack/react-query"
import {
  AlertTriangleIcon,
  ArchiveRestoreIcon,
  FileArchiveIcon,
  UploadIcon,
  XIcon,
} from "lucide-react"
import { toast } from "sonner"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from "@/components/ui/field"
import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from "@/components/ui/progress"
import { Spinner } from "@/components/ui/spinner"
import { formatBytes } from "@/lib/format"
import { useLocale, useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { invalidateSites } from "../api"
import { slugReady, useSlugCheck } from "../hooks/use-slug-check"
import { useSitesHost } from "../hooks/use-sites-host"
import { normalizeSlug } from "../lib/slug"
import {
  DEPLOY_MAX_BYTES,
  DEPLOY_MAX_FILES,
  deployErrorMessage,
  deployZip,
  readZip,
  zipProblem,
  type DeployProgress,
  type ZipContents,
} from "../lib/zip"
import { PublishResult } from "./PublishResult"
import { SlugField } from "./SlugField"

export interface ZipDeployDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Deploy into this existing site (the address is fixed). */
  slug?: string
}

export function ZipDeployDialog({
  open,
  onOpenChange,
  slug,
}: ZipDeployDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100svh-2rem)] grid-cols-[minmax(0,1fr)] gap-5 overflow-y-auto sm:max-w-lg">
        <ZipDeployBody slug={slug} onOpenChange={onOpenChange} />
      </DialogContent>
    </Dialog>
  )
}

type Picked =
  | { state: "idle" }
  | { state: "reading"; name: string }
  | { state: "ready"; name: string; contents: ZipContents }
  | { state: "error"; name: string }

function ZipDeployBody({
  slug: fixedSlug,
  onOpenChange,
}: Pick<ZipDeployDialogProps, "slug" | "onOpenChange">) {
  const t = useT()
  const locale = useLocale()
  const client = useQueryClient()
  const sitesHost = useSitesHost()
  const [slug, setSlug] = React.useState(fixedSlug ?? "")
  const [picked, setPicked] = React.useState<Picked>({ state: "idle" })
  const [clear, setClear] = React.useState(true)
  const [dragging, setDragging] = React.useState(false)
  const [progress, setProgress] = React.useState<DeployProgress | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [deployed, setDeployed] = React.useState<{
    slug: string
    files: number
  } | null>(null)
  const abort = React.useRef<AbortController | null>(null)
  const input = React.useRef<HTMLInputElement>(null)

  const status = useSlugCheck(slug, {
    kind: "static",
    source: null,
    enabled: !deployed,
  })
  const normalized = normalizeSlug(slug)
  const deploying = progress !== null && !deployed && !error
  const contents = picked.state === "ready" ? picked.contents : null
  const problem = contents ? zipProblem(contents) : null
  const ready =
    contents !== null && problem === null && slugReady(status) && !deploying

  React.useEffect(() => () => abort.current?.abort(), [])

  async function pick(file: File | undefined) {
    if (!file) return
    setError(null)
    setPicked({ state: "reading", name: file.name })
    try {
      const result = await readZip(await file.arrayBuffer())
      setPicked({ state: "ready", name: file.name, contents: result })
    } catch {
      setPicked({ state: "error", name: file.name })
    }
  }

  async function deploy() {
    if (!contents || problem) return
    const controller = new AbortController()
    abort.current = controller
    setError(null)
    setProgress({
      phase: "preparing",
      files: 0,
      totalFiles: contents.entries.length,
      bytes: 0,
      totalBytes: contents.totalSize,
    })
    try {
      const done = await deployZip({
        slug: normalized,
        entries: contents.entries,
        clear,
        signal: controller.signal,
        onProgress: setProgress,
      })
      setDeployed({ slug: normalized, files: done.files })
      toast.success(t("sites.zipDone", { count: done.files }))
    } catch (failure) {
      const message = deployErrorMessage(failure)
      if (message === null) toast(t("sites.zipCanceled"))
      setError(message ?? t("sites.zipCanceled"))
      setProgress(null)
    } finally {
      void invalidateSites(client)
      abort.current = null
    }
  }

  const percent =
    progress && progress.totalBytes > 0
      ? Math.round((progress.bytes / progress.totalBytes) * 100)
      : null

  return (
    <>
      <DialogHeader className="flex-row items-center gap-3.5">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-brand-strong">
          <ArchiveRestoreIcon className="size-5" />
        </span>
        <div className="min-w-0 space-y-0.5 pr-6">
          <DialogTitle className="leading-snug text-balance break-words">
            {fixedSlug
              ? t("sites.zipTitleFor", { slug: fixedSlug })
              : t("sites.zipTitle")}
          </DialogTitle>
          <DialogDescription>{t("sites.zipDescription")}</DialogDescription>
        </div>
      </DialogHeader>

      {deployed ? (
        <>
          <PublishResult
            slug={deployed.slug}
            sitesHost={sitesHost}
            summary={t("sites.zipDone", { count: deployed.files })}
          />
          <DialogFooter>
            <Button onClick={() => onOpenChange(false)}>
              {t("common.done")}
            </Button>
          </DialogFooter>
        </>
      ) : (
        <form
          className="grid gap-5"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            if (ready) void deploy()
          }}
        >
          {!fixedSlug ? (
            <SlugField
              id="zip-slug"
              value={slug}
              onChange={setSlug}
              status={status}
              sitesHost={sitesHost}
              disabled={deploying}
              autoFocus
            />
          ) : null}

          <div className="grid gap-2">
            <input
              ref={input}
              type="file"
              accept=".zip,application/zip"
              className="sr-only"
              tabIndex={-1}
              data-testid="zip-input"
              onChange={(event) => {
                void pick(event.target.files?.[0])
                event.target.value = ""
              }}
            />
            {contents ? (
              <div className="flex items-center gap-3 rounded-3xl bg-surface-sunken p-3.5">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-kind-archive/10 text-kind-archive">
                  <FileArchiveIcon className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {picked.state === "ready" ? picked.name : ""}
                  </p>
                  <p className="numeric text-xs text-muted-foreground">
                    {t("sites.zipSummary", {
                      count: contents.entries.length,
                      size: formatBytes(contents.totalSize, locale),
                    })}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("sites.zipClear")}
                  disabled={deploying}
                  onClick={() => setPicked({ state: "idle" })}
                >
                  <XIcon />
                </Button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => input.current?.click()}
                onDragOver={(event) => {
                  event.preventDefault()
                  setDragging(true)
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => {
                  event.preventDefault()
                  setDragging(false)
                  void pick(event.dataTransfer.files[0])
                }}
                disabled={picked.state === "reading"}
                className={cn(
                  "flex min-h-32 flex-col items-center justify-center gap-2 rounded-3xl border border-dashed bg-surface/60 px-4 py-6 text-center transition-colors outline-none",
                  "focus-visible:ring-3 focus-visible:ring-ring/30 hover-device:hover:bg-muted/60",
                  dragging && "border-brand bg-brand-soft"
                )}
              >
                {picked.state === "reading" ? (
                  <Spinner className="size-5" />
                ) : (
                  <UploadIcon className="size-5 text-muted-foreground" />
                )}
                <span className="text-sm font-medium">
                  {picked.state === "reading"
                    ? t("sites.zipReading")
                    : t("sites.zipPick")}
                </span>
                <span className="numeric text-xs text-muted-foreground">
                  {t("sites.zipLimits", {
                    files: DEPLOY_MAX_FILES,
                    size: formatBytes(DEPLOY_MAX_BYTES, locale),
                  })}
                </span>
              </button>
            )}
            {picked.state === "error" ? (
              <p className="text-[0.8125rem] text-destructive" role="alert">
                {t("sites.zipInvalid")}
              </p>
            ) : null}
            {problem ? (
              <p className="text-[0.8125rem] text-destructive" role="alert">
                {problem === "empty"
                  ? t("sites.zipEmpty")
                  : t("sites.zipTooLarge", {
                      files: DEPLOY_MAX_FILES,
                      size: formatBytes(DEPLOY_MAX_BYTES, locale),
                    })}
              </p>
            ) : null}
            {contents &&
            !problem &&
            (contents.strippedRoot || contents.skipped > 0) ? (
              <p className="text-xs text-muted-foreground">
                {contents.strippedRoot
                  ? t("sites.zipStripped", { root: contents.strippedRoot })
                  : null}{" "}
                {contents.skipped > 0
                  ? t("sites.zipSkipped", { count: contents.skipped })
                  : null}
              </p>
            ) : null}
            {contents &&
            !problem &&
            !contents.entries.some((entry) => entry.path === "index.html") ? (
              <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0 text-warning" />
                {t("sites.zipNoIndex")}
              </p>
            ) : null}
          </div>

          <Field orientation="horizontal">
            <Checkbox
              id="zip-clear"
              checked={clear}
              onCheckedChange={(value) => setClear(value === true)}
              disabled={deploying}
            />
            <FieldContent>
              <FieldLabel htmlFor="zip-clear">
                {t("sites.zipReplace")}
              </FieldLabel>
              <FieldDescription>{t("sites.zipReplaceHint")}</FieldDescription>
            </FieldContent>
          </Field>

          {deploying && progress ? (
            <Progress value={percent} aria-label={t("sites.zipProgress")}>
              <ProgressLabel>
                {progress.phase === "preparing"
                  ? t("sites.zipPreparing")
                  : t("sites.zipUploading", {
                      done: progress.files,
                      total: progress.totalFiles,
                    })}
              </ProgressLabel>
              <ProgressValue />
            </Progress>
          ) : null}

          {error ? (
            <Alert variant="destructive">
              <AlertTriangleIcon />
              <AlertTitle>{t("sites.zipFailed")}</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          <DialogFooter>
            {deploying ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => abort.current?.abort()}
              >
                {t("common.cancel")}
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                onClick={() => onOpenChange(false)}
              >
                {t("common.cancel")}
              </Button>
            )}
            <Button type="submit" disabled={!ready}>
              {deploying ? <Spinner data-icon="inline-start" /> : null}
              {error ? t("common.retry") : t("sites.zipDeploy")}
            </Button>
          </DialogFooter>
        </form>
      )}
    </>
  )
}
