import * as React from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { AlertTriangleIcon } from "lucide-react"
import type {
  GeneratedPublishResponse,
  ListItem,
  PublishFinishResponse,
  PublishFolderResponse,
} from "@shared/api"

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
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { ChoiceChips } from "@/features/shares"
import { FolderPicker } from "@/features/settings"
import { isApiError } from "@/lib/api"
import { formatBytes } from "@/lib/format"
import { useLocale, useT } from "@/lib/i18n"

import { invalidateSites, sitesApi } from "../api"
import { slugReady, useSlugCheck } from "../hooks/use-slug-check"
import {
  folderItem,
  sourceName,
  usePublishInputs,
} from "../hooks/use-publish-inputs"
import { useSitesHost } from "../hooks/use-sites-host"
import { driveDocsIO } from "../lib/drive"
import { docsIssue, prepareDocs, type DocsPrepared } from "../lib/docs"
import { kindMeta, siteKindOf, type PublishKind } from "../lib/kinds"
import { parseNavText } from "../lib/nav"
import { availableKinds, needsSource, planFor } from "../lib/plan"
import {
  albumBody,
  bookshelfBody,
  downloadsBody,
  folderBody,
  navBody,
  podcastBody,
  runDirPublish,
  runDocsPublish,
  type GeneratedOptions,
} from "../lib/publish"
import {
  initialPublishState,
  isActive,
  publishReducer,
  type PublishEvent,
  type PublishState,
} from "../lib/publish-state"
import { normalizeSlug, sourceKey, suggestSlugFor } from "../lib/slug"
import { KindTile } from "./KindTile"
import {
  KindChips,
  SourceSummary,
  StagedProgress,
  limitText,
} from "./publish-parts"
import { PublishResult } from "./PublishResult"
import { SlugField } from "./SlugField"

export interface PublishRequest {
  kind: PublishKind
  /** Folder (or selected items) to publish. Empty = the dialog asks for a folder. */
  sources: readonly ListItem[]
  /** Folder the sources live in ("" = root). */
  folder: string
}

export interface PublishDialogProps extends PublishRequest {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function PublishDialog({
  open,
  onOpenChange,
  ...request
}: PublishDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100svh-2rem)] grid-cols-[minmax(0,1fr)] gap-5 overflow-y-auto sm:max-w-xl">
        {/* Unmounted on close, so every opening starts from a clean form. */}
        <PublishBody request={request} onOpenChange={onOpenChange} />
      </DialogContent>
    </Dialog>
  )
}

interface Done {
  slug: string
  summary: string
  feed: boolean
}

function PublishBody({
  request,
  onOpenChange,
}: {
  request: PublishRequest
  onOpenChange: (open: boolean) => void
}) {
  const t = useT()
  const locale = useLocale()
  const client = useQueryClient()
  const sitesHost = useSitesHost()

  const pageLevel = request.sources.length === 0
  const kinds = React.useMemo(
    () => availableKinds(request.sources),
    [request.sources]
  )
  const [kind, setKind] = React.useState<PublishKind>(
    kinds.includes(request.kind) ? request.kind : (kinds[0] ?? request.kind)
  )
  const [picked, setPicked] = React.useState<ListItem | null>(null)
  const sources = pageLevel ? (picked ? [picked] : []) : request.sources
  const inputs = usePublishInputs(kind, sources)
  const plan = React.useMemo(
    () => planFor(kind, inputs.items),
    [kind, inputs.items]
  )
  const meta = kindMeta(siteKindOf(kind))

  const [slugEdit, setSlugEdit] = React.useState<string | null>(null)
  const [titleEdit, setTitleEdit] = React.useState<string | null>(null)
  const [lang, setLang] = React.useState<"zh" | "en">(locale)
  const [description, setDescription] = React.useState("")
  const [includeOriginals, setIncludeOriginals] = React.useState(false)
  const [useReadme, setUseReadme] = React.useState(true)
  const [navText, setNavText] = React.useState("")

  const baseName = sourceName(inputs, plan)
  const fallbackSlug =
    kind === "site" ? "site" : kind === "nav" ? "links" : kind
  const slug = slugEdit ?? suggestSlugFor(baseName, fallbackSlug)
  const title = titleEdit ?? (baseName || t(meta.label))

  const nav = React.useMemo(() => parseNavText(navText), [navText])
  const folderKey = inputs.folder ? sourceKey(inputs.folder.key) : null
  const rootFolder = inputs.folder !== null && folderKey === ""

  /* docs: notes are read and parsed before anything is published */
  const docsKeys = plan.files.map((file) => file.key).join("\n")
  const docsEnabled =
    kind === "docs" && plan.files.length > 0 && plan.issue === null
  const prepared = useQuery({
    queryKey: ["sites", "docs-prepare", docsKeys],
    queryFn: ({ signal }) =>
      prepareDocs(plan.files, driveDocsIO, t("sites.docsHeading"), signal),
    enabled: docsEnabled,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  })
  const preparedDocs = prepared.data
  const docsProblem = preparedDocs
    ? docsIssue(
        preparedDocs.docs.length,
        preparedDocs.images.length,
        preparedDocs.bytes
      )
    : null
  const issue = kind === "docs" ? (plan.issue ?? docsProblem) : plan.issue

  const status = useSlugCheck(slug, {
    kind: siteKindOf(kind),
    source: folderKey,
  })

  /* running */
  const [staged, dispatch] = React.useReducer(
    (
      state: PublishState<PublishFinishResponse>,
      event: PublishEvent<PublishFinishResponse>
    ) => publishReducer(state, event),
    undefined,
    () => initialPublishState<PublishFinishResponse>()
  )
  const abort = React.useRef<AbortController | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [done, setDone] = React.useState<Done | null>(null)
  const stagedKind = kind === "dir" || kind === "docs"
  const running = busy || isActive(staged)

  React.useEffect(() => () => abort.current?.abort(), [])

  /* what is needed before publishing */
  const hasSource = !needsSource(kind) || sources.length > 0
  const sourceOk =
    kind === "site" || kind === "dir"
      ? inputs.folder !== null && !rootFolder
      : kind === "nav"
        ? nav.count > 0 && !nav.tooMany
        : plan.files.length > 0 && !inputs.loading && !inputs.failed
  const docsReady =
    kind !== "docs" || (preparedDocs !== undefined && !prepared.isPending)
  const canPublish =
    hasSource &&
    sourceOk &&
    issue === null &&
    docsReady &&
    slugReady(status) &&
    !running &&
    (kind !== "dir" || !inputs.loading)

  const options: GeneratedOptions = {
    lang,
    title: title.trim(),
    description,
    readmeKey: useReadme ? plan.readme?.key : null,
    includeOriginals,
  }

  function finish(slugDone: string, summary: string, feed = false) {
    setDone({ slug: slugDone, summary, feed })
    void invalidateSites(client)
  }

  async function publish() {
    if (!canPublish) return
    const target = normalizeSlug(slug)
    setError(null)
    const keys = plan.files.map((file) => file.key)
    try {
      if (kind === "dir" || kind === "docs") {
        const controller = new AbortController()
        abort.current = controller
        const emit = (event: PublishEvent<PublishFinishResponse>) => {
          dispatch(event)
          if (event.type === "done") {
            finish(
              target,
              t("sites.summaryFiles", { count: event.result.copied })
            )
          }
          if (
            event.type === "done" ||
            event.type === "failed" ||
            event.type === "canceled"
          )
            void invalidateSites(client)
        }
        if (kind === "dir") {
          await runDirPublish({
            slug: target,
            source: folderKey ?? "",
            lang,
            title: title.trim(),
            signal: controller.signal,
            emit,
          })
        } else if (preparedDocs) {
          await runDocsPublish({
            slug: target,
            prepared: preparedDocs,
            lang,
            title: title.trim(),
            signal: controller.signal,
            emit,
          })
        }
        abort.current = null
        return
      }
      setBusy(true)
      if (kind === "site") {
        const result = await sitesApi.post<PublishFolderResponse>(
          folderBody(target, folderKey ?? "")
        )
        finish(target, t("sites.summaryFiles", { count: result.copied }))
      } else if (kind === "nav") {
        const result = await sitesApi.post<GeneratedPublishResponse>(
          navBody(target, nav.groups, options)
        )
        finish(
          target,
          t("sites.summaryLinks", { count: result.count ?? nav.count })
        )
      } else {
        const body =
          kind === "album"
            ? albumBody(target, keys, options)
            : kind === "podcast"
              ? podcastBody(target, keys, options)
              : kind === "downloads"
                ? downloadsBody(target, keys, options)
                : bookshelfBody(target, keys, options)
        const result = await sitesApi.post<GeneratedPublishResponse>(body)
        const skipped = result.skipped
          ? ` ${t("sites.summarySkipped", { count: result.skipped })}`
          : ""
        finish(
          target,
          `${t("sites.summaryFiles", { count: result.copied })}${skipped}`,
          kind === "podcast"
        )
      }
    } catch (failure) {
      const message = isApiError(failure)
        ? failure.message
        : t("common.unknownError")
      setError(message)
      toast.error(message)
    } finally {
      setBusy(false)
    }
  }

  const progressLabel =
    staged.phase === "planning"
      ? t("sites.phasePlanning")
      : staged.phase === "finishing"
        ? t("sites.phaseFinishing")
        : kind === "docs"
          ? t("sites.phaseUploadingDocs", {
              done: staged.done,
              total: staged.total,
            })
          : t("sites.phaseCopying", { done: staged.done, total: staged.total })

  const sourceLine = (() => {
    if (kind === "site")
      return folderKey !== null ? t("sites.sourceSite") : null
    if (kind === "nav") return null
    if (kind === "docs") {
      if (!preparedDocs)
        return plan.files.length
          ? t("sites.sourceDocsRaw", { count: plan.files.length })
          : t("sites.sourceNone")
      return t("sites.sourceDocs", {
        docs: preparedDocs.docs.length,
        images: preparedDocs.images.length,
        size: formatBytes(preparedDocs.bytes, locale),
      })
    }
    if (kind === "dir")
      return `${t("sites.sourceFiles", { count: plan.files.length, size: formatBytes(plan.bytes, locale) })}${
        plan.subdirs
          ? ` · ${t("sites.subdirsPrivate", { count: plan.subdirs })}`
          : ""
      }`
    return t("sites.sourceFiles", {
      count: plan.files.length,
      size: formatBytes(plan.bytes, locale),
    })
  })()

  if (done) {
    return (
      <>
        <DialogHeader className="sr-only">
          <DialogTitle>{t("sites.publishedTitle")}</DialogTitle>
          <DialogDescription>{done.summary}</DialogDescription>
        </DialogHeader>
        <PublishResult
          slug={done.slug}
          sitesHost={sitesHost}
          summary={done.summary}
          feed={done.feed}
        />
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>
            {t("common.done")}
          </Button>
        </DialogFooter>
      </>
    )
  }

  const showFolderPicker = pageLevel && needsSource(kind) && !picked

  return (
    <>
      <DialogHeader className="flex-row items-center gap-3.5">
        <KindTile kind={siteKindOf(kind)} className="size-10" />
        <div className="min-w-0 space-y-0.5 pr-6">
          <DialogTitle className="leading-snug text-balance break-words">
            {t(meta.action)}
          </DialogTitle>
          <DialogDescription>{t(meta.blurb)}</DialogDescription>
        </div>
      </DialogHeader>

      <form
        className="grid gap-5"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void publish()
        }}
      >
        {kinds.length > 1 ? (
          <KindChips
            value={kind}
            onValueChange={setKind}
            kinds={kinds}
            disabled={running}
          />
        ) : null}

        {showFolderPicker ? (
          <div className="grid gap-2">
            <p className="text-sm font-medium">{t("sites.pickFolder")}</p>
            <FolderPicker
              onPick={(path) =>
                setPicked(folderItem(path, t("sites.rootName")))
              }
            />
          </div>
        ) : needsSource(kind) ? (
          <SourceSummary
            folder={inputs.folder}
            line={sourceLine}
            ignored={inputs.folder ? 0 : plan.ignored}
            loading={inputs.loading || (docsEnabled && prepared.isPending)}
            onClear={pageLevel && !running ? () => setPicked(null) : undefined}
          />
        ) : null}

        {showFolderPicker ? null : (
          <>
            {rootFolder && (kind === "site" || kind === "dir") ? (
              <p className="text-[0.8125rem] text-destructive" role="alert">
                {t("sites.rootNotAllowed")}
              </p>
            ) : null}
            {inputs.failed ? (
              <Alert variant="destructive">
                <AlertTriangleIcon />
                <AlertTitle>{t("sites.listingFailed")}</AlertTitle>
                <AlertDescription>
                  <Button
                    type="button"
                    variant="link"
                    className="h-auto p-0"
                    onClick={inputs.retry}
                  >
                    {t("common.retry")}
                  </Button>
                </AlertDescription>
              </Alert>
            ) : null}
            {prepared.isError ? (
              <Alert variant="destructive">
                <AlertTriangleIcon />
                <AlertTitle>{t("sites.docsReadFailed")}</AlertTitle>
                <AlertDescription>
                  {prepared.error instanceof Error
                    ? prepared.error.message
                    : t("common.unknownError")}
                </AlertDescription>
              </Alert>
            ) : null}
            {issue && hasSource && !inputs.loading && kind !== "nav" ? (
              <Alert variant="destructive" data-testid="publish-issue">
                <AlertTriangleIcon />
                <AlertDescription>
                  {limitText(t, kind, issue, locale)}
                </AlertDescription>
              </Alert>
            ) : null}
            {kind === "docs" && preparedDocs && !docsProblem ? (
              <DocsNotes prepared={preparedDocs} />
            ) : null}

            {kind === "nav" ? (
              <Field
                data-invalid={
                  nav.badLines.length > 0 || nav.tooMany ? true : undefined
                }
              >
                <FieldLabel htmlFor="nav-text">
                  {t("sites.navLinks")}
                </FieldLabel>
                <Textarea
                  id="nav-text"
                  value={navText}
                  onChange={(event) => setNavText(event.target.value)}
                  rows={7}
                  placeholder={t("sites.navPlaceholder")}
                  disabled={running}
                  spellCheck={false}
                  className="min-h-36 numeric text-[0.8125rem]"
                />
                <FieldDescription>
                  {nav.badLines.length > 0
                    ? t("sites.navBadLines", {
                        lines: nav.badLines.slice(0, 6).join(", "),
                      })
                    : nav.tooMany
                      ? t("sites.navTooMany")
                      : nav.count > 0
                        ? t("sites.navCount", {
                            count: nav.count,
                            groups: nav.groups.length,
                          })
                        : t("sites.navFormat")}
                </FieldDescription>
              </Field>
            ) : null}

            <SlugField
              id="publish-slug"
              value={slug}
              onChange={(value) => setSlugEdit(value)}
              status={status}
              sitesHost={sitesHost}
              disabled={running}
            />

            {kind !== "site" ? (
              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                <Field>
                  <FieldLabel htmlFor="publish-title">
                    {t("sites.titleLabel")}
                  </FieldLabel>
                  <Input
                    id="publish-title"
                    value={title}
                    onChange={(event) => setTitleEdit(event.target.value)}
                    maxLength={200}
                    disabled={running}
                  />
                </Field>
                <Field>
                  <FieldLabel id="publish-lang-label">
                    {t("sites.langLabel")}
                  </FieldLabel>
                  <ChoiceChips
                    value={lang}
                    onValueChange={setLang}
                    label={t("sites.langLabel")}
                    options={[
                      { value: "zh", label: t("sites.langZh") },
                      { value: "en", label: t("sites.langEn") },
                    ]}
                  />
                </Field>
              </div>
            ) : null}

            {kind === "podcast" ? (
              <Field>
                <FieldLabel htmlFor="publish-description">
                  {t("sites.descriptionLabel")}
                </FieldLabel>
                <Textarea
                  id="publish-description"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  rows={2}
                  maxLength={1000}
                  disabled={running}
                  placeholder={t("sites.descriptionPlaceholder")}
                />
              </Field>
            ) : null}

            {kind === "album" ? (
              <Field orientation="horizontal">
                <Checkbox
                  id="publish-originals"
                  checked={includeOriginals}
                  onCheckedChange={(value) =>
                    setIncludeOriginals(value === true)
                  }
                  disabled={running}
                />
                <FieldContent>
                  <FieldLabel htmlFor="publish-originals">
                    {t("sites.originalsLabel")}
                  </FieldLabel>
                  <FieldDescription>
                    {t("sites.originalsHint")}
                  </FieldDescription>
                </FieldContent>
              </Field>
            ) : null}

            {kind === "downloads" && plan.readme ? (
              <Field orientation="horizontal">
                <Checkbox
                  id="publish-readme"
                  checked={useReadme}
                  onCheckedChange={(value) => setUseReadme(value === true)}
                  disabled={running}
                />
                <FieldContent>
                  <FieldLabel htmlFor="publish-readme">
                    {t("sites.readmeLabel", { name: plan.readme.name })}
                  </FieldLabel>
                  <FieldDescription>{t("sites.readmeHint")}</FieldDescription>
                </FieldContent>
              </Field>
            ) : null}

            {stagedKind ? (
              <StagedProgress state={staged} label={progressLabel} />
            ) : null}

            {error ? (
              <Alert variant="destructive" data-testid="publish-error">
                <AlertTriangleIcon />
                <AlertTitle>{t("sites.publishFailed")}</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
          </>
        )}

        <DialogFooter>
          {isActive(staged) ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => abort.current?.abort()}
            >
              {t("sites.cancelPublish")}
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={busy}
            >
              {t("common.cancel")}
            </Button>
          )}
          <Button type="submit" disabled={!canPublish}>
            {running ? <Spinner data-icon="inline-start" /> : null}
            {running
              ? t("sites.publishing")
              : staged.phase === "failed" || staged.phase === "canceled"
                ? t("sites.publishAgain")
                : status.state === "conflict"
                  ? t("sites.publishReplace")
                  : t("sites.publish")}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}

function DocsNotes({ prepared }: { prepared: DocsPrepared }) {
  const t = useT()
  const notes = [
    prepared.missing > 0
      ? t("sites.docsMissing", { count: prepared.missing })
      : null,
    prepared.outOfScope > 0
      ? t("sites.docsOutOfScope", { count: prepared.outOfScope })
      : null,
    prepared.shortened > 0
      ? t("sites.docsShortened", { count: prepared.shortened })
      : null,
    prepared.shortenedImages > 0
      ? t("sites.docsShortenedImages", { count: prepared.shortenedImages })
      : null,
  ].filter((note): note is string => note !== null)
  if (notes.length === 0) return null
  return (
    <ul
      className="grid gap-1 rounded-2xl bg-warning/10 px-3.5 py-2.5 text-[0.8125rem]"
      data-testid="docs-notes"
    >
      {notes.map((note) => (
        <li key={note} className="flex items-start gap-2">
          <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0 text-warning" />
          {note}
        </li>
      ))}
    </ul>
  )
}
