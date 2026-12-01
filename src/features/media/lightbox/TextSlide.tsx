import * as React from "react"
import { useQueryClient } from "@tanstack/react-query"
import { extension, parentKey } from "@shared/paths"
import {
  CheckIcon,
  EyeIcon,
  FileWarningIcon,
  CodeIcon,
  PencilIcon,
  RotateCwIcon,
} from "lucide-react"
import { toast } from "sonner"

import { SegmentedControl } from "@/components/segmented-control"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { folderQueryKey } from "@/features/files"
import { isApiError } from "@/lib/api"
import { useLocale, useT } from "@/lib/i18n"
import { formatBytes, formatNumber } from "@/lib/format"
import { fileUrl } from "@/lib/paths"
import { cn } from "@/lib/utils"

import { languageOf, tokenize, type Token, type TokenKind } from "./highlight"
import { hydrateEmbeddedImages } from "./embedded-images"
import { SlideMessage } from "./SlideMessage"
import {
  lineCount,
  loadText,
  saveText,
  SaveConflictError,
  TEXT_PREVIEW_MAX_BYTES,
} from "./text-file"
import type { SlideProps } from "./types"

const isMac =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)
/** Above this the editor drops the live highlight layer (plain textarea) to stay responsive. */
const LIVE_HIGHLIGHT_MAX_CHARS = 120_000

const TOKEN_CLASS: Record<TokenKind, string | undefined> = {
  plain: undefined,
  comment: "text-muted-foreground italic",
  string: "text-kind-sheet",
  number: "text-kind-slides",
  keyword: "text-kind-code font-medium",
  type: "text-kind-folder",
  punct: "text-foreground/65",
  tag: "text-kind-pdf",
  attr: "text-kind-archive",
}

const CODE_TEXT =
  "font-mono text-[0.8125rem] leading-[1.65] [tab-size:4] whitespace-pre-wrap [overflow-wrap:anywhere]"

/** Resolves `./img.png`, `../a/b.md` against the document's folder → a drive URL. */
export function resolveRelative(folder: string, path: string): string {
  const clean = path.split(/[?#]/)[0]!
  const parts = clean.startsWith("/") ? [] : folder.split("/").filter(Boolean)
  for (const raw of clean.split("/")) {
    let segment = raw
    try {
      segment = decodeURIComponent(raw)
    } catch {
      // keep as typed
    }
    if (!segment || segment === ".") continue
    if (segment === "..") parts.pop()
    else parts.push(segment)
  }
  return fileUrl(parts.join("/"))
}

/** Splits highlight tokens into lines (each line its own block, so numbers stay aligned when wrapping). */
function toLines(tokens: readonly Token[]): Token[][] {
  const lines: Token[][] = [[]]
  for (const token of tokens) {
    const parts = token.text.split("\n")
    parts.forEach((part, index) => {
      if (index > 0) lines.push([])
      if (part) lines[lines.length - 1]!.push({ kind: token.kind, text: part })
    })
  }
  return lines
}

const CodeLines = React.memo(function CodeLines({
  text,
  name,
  numbered,
}: {
  text: string
  name: string
  numbered: boolean
}) {
  const lines = React.useMemo(() => {
    const ext = extension(name)
    const language =
      ext === "md" || ext === "markdown" || ext === "mdx"
        ? "plain"
        : languageOf(name)
    return toLines(tokenize(text, language))
  }, [text, name])
  return (
    <div aria-hidden className={cn(CODE_TEXT, "text-foreground")}>
      {lines.map((line, index) => (
        <div
          key={index}
          className="relative"
          style={numbered ? { paddingLeft: "var(--gutter)" } : undefined}
        >
          {numbered ? (
            <span className="absolute left-0 w-[calc(var(--gutter)-1.25rem)] text-right numeric text-muted-foreground/60 select-none">
              {index + 1}
            </span>
          ) : null}
          {line.length
            ? line.map((token, i) =>
                token.kind === "plain" ? (
                  token.text
                ) : (
                  <span key={i} className={TOKEN_CLASS[token.kind]}>
                    {token.text}
                  </span>
                )
              )
            : " "}
        </div>
      ))}
    </div>
  )
})

type MarkdownModule = typeof import("./markdown")
let markdownModule: Promise<MarkdownModule> | null = null

/** markdown-it is loaded with the first Markdown file, not with the viewer. */
function useMarkdown(enabled: boolean): MarkdownModule | null {
  const [loaded, setLoaded] = React.useState<MarkdownModule | null>(null)
  React.useEffect(() => {
    if (!enabled || loaded) return
    let alive = true
    markdownModule ??= import("./markdown")
    void markdownModule.then((module) => {
      if (alive) setLoaded(module)
    })
    return () => {
      alive = false
    }
  }, [enabled, loaded])
  return loaded
}

/** Sanitised HTML of a Markdown document, links and images resolved next to the file. */
function MarkdownView({
  module,
  text,
  folder,
}: {
  module: MarkdownModule
  text: string
  folder: string
}) {
  const html = React.useMemo(
    () =>
      module.renderMarkdown(text, {
        resolve: (path) => resolveRelative(folder, path),
      }),
    [module, text, folder]
  )
  // Sanitised: markdown-it with html:false, then an allowlist pass (./markdown.ts).
  const ref = React.useRef<HTMLDivElement>(null)
  // Embedded in the extension, <img> cannot send Authorization: swap drive images for blobs.
  React.useEffect(
    () => (ref.current ? hydrateEmbeddedImages(ref.current) : undefined),
    [html]
  )
  return (
    <div
      ref={ref}
      className={PROSE}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

const PROSE = cn(
  "mx-auto max-w-[44rem] text-[0.9375rem] leading-[1.75] [overflow-wrap:anywhere] text-foreground/90",
  "[&_a]:font-medium [&_a]:text-brand-strong [&_a]:underline [&_a]:decoration-brand/40 [&_a]:underline-offset-[3px] hover:[&_a]:decoration-brand [&_p]:my-4 [&>*:first-child]:mt-0",
  "[&_h1]:mt-10 [&_h1]:mb-4 [&_h1]:text-[1.875rem] [&_h1]:leading-tight [&_h1]:font-semibold [&_h1]:tracking-[-0.02em] [&_h1]:text-foreground",
  "[&_h2]:mt-9 [&_h2]:mb-3 [&_h2]:border-b [&_h2]:pb-2 [&_h2]:text-[1.375rem] [&_h2]:font-semibold [&_h2]:tracking-[-0.015em] [&_h2]:text-foreground",
  "[&_h3]:mt-7 [&_h3]:mb-2 [&_h3]:text-[1.125rem] [&_h3]:font-semibold [&_h3]:text-foreground [&_h4]:mt-6 [&_h4]:font-semibold",
  "[&_li]:my-1.5 [&_li]:pl-1 [&_li::marker]:text-muted-foreground [&_ol]:my-4 [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:my-4 [&_ul]:list-disc [&_ul]:pl-6",
  "[&_blockquote]:my-5 [&_blockquote]:border-l-[3px] [&_blockquote]:border-brand/50 [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground",
  "[&_code]:rounded-md [&_code]:bg-muted [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.84em]",
  "[&_pre]:my-5 [&_pre]:overflow-x-auto [&_pre]:rounded-2xl [&_pre]:bg-surface-sunken [&_pre]:p-4 [&_pre]:text-[0.8125rem] [&_pre]:leading-relaxed [&_pre_code]:bg-transparent [&_pre_code]:p-0",
  "[&_hr]:my-8 [&_img]:my-5 [&_img]:max-w-full [&_img]:rounded-2xl [&_strong]:font-semibold [&_strong]:text-foreground",
  "[&_table]:my-5 [&_table]:w-full [&_table]:border-collapse [&_table]:text-sm [&_td]:border-b [&_td]:px-3 [&_td]:py-2 [&_th]:border-b [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:font-semibold"
)

type LoadState =
  | { key: string; status: "loading" }
  | { key: string; status: "error"; error: unknown }
  | { key: string; status: "ready"; text: string; etag: string | null }

/**
 * Text, code and Markdown. Code is highlighted (WIP highlighter, text-only tokens), Markdown is
 * rendered through markdown-it + an allowlist sanitizer. "Edit" turns the page into an editor:
 * a transparent textarea over the live-highlighted text, ⌘S saves with `If-Match`, a 412 asks
 * whether to overwrite or reload.
 */
export function TextSlide({ item, current, insets, handleRef }: SlideProps) {
  const t = useT()
  const locale = useLocale()
  const queryClient = useQueryClient()
  const markdown = ["md", "markdown", "mdx"].includes(extension(item.name))
  const [reloadKey, setReloadKey] = React.useState(0)
  const loadKey = `${item.key}\n${reloadKey}`
  const [loaded, setState] = React.useState<LoadState>({
    key: loadKey,
    status: "loading",
  })
  // A different file (or a reload) is loading until its own result arrives.
  const state = React.useMemo<LoadState>(
    () =>
      loaded.key === loadKey ? loaded : { key: loadKey, status: "loading" },
    [loaded, loadKey]
  )
  const [mode, setMode] = React.useState<"preview" | "source">(
    markdown ? "preview" : "source"
  )
  const [draft, setDraft] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [conflict, setConflict] = React.useState(false)
  const [confirmDiscard, setConfirmDiscard] = React.useState(false)
  const textareaRef = React.useRef<HTMLTextAreaElement>(null)
  const tooLarge = item.size > TEXT_PREVIEW_MAX_BYTES
  const markdownLib = useMarkdown(markdown && mode === "preview")

  React.useEffect(() => {
    if (tooLarge) return
    const controller = new AbortController()
    loadText(item.key, controller.signal)
      .then((result) => setState({ key: loadKey, status: "ready", ...result }))
      .catch((error) => {
        if (!controller.signal.aborted)
          setState({ key: loadKey, status: "error", error })
      })
    return () => controller.abort()
  }, [item.key, tooLarge, loadKey])

  const editing = draft !== null
  const saved = state.status === "ready" ? state.text : ""
  const dirty = editing && draft !== saved

  React.useEffect(() => {
    if (!current) return
    handleRef({ isDirty: () => dirty })
    return () => handleRef(null)
  }, [current, dirty, handleRef])

  const startEditing = () => {
    if (state.status !== "ready") return
    setDraft(state.text)
    if (markdown) setMode("source")
    requestAnimationFrame(() => textareaRef.current?.focus())
  }

  const save = React.useCallback(
    async (force = false) => {
      if (draft === null || state.status !== "ready" || saving) return
      setSaving(true)
      try {
        const etag = await saveText(
          item.key,
          draft,
          force ? null : state.etag,
          item.contentType
        )
        setState({ key: loadKey, status: "ready", text: draft, etag })
        setConflict(false)
        toast.success(t("media.saved"), { id: `saved:${item.key}` })
        void queryClient.invalidateQueries({
          queryKey: folderQueryKey(parentKey(item.key)),
        })
      } catch (error) {
        if (error instanceof SaveConflictError) setConflict(true)
        else
          toast.error(
            t("media.saveFailed", {
              message: isApiError(error)
                ? error.message
                : t("common.unknownError"),
            })
          )
      } finally {
        setSaving(false)
      }
    },
    [draft, state, saving, item.key, item.contentType, loadKey, queryClient, t]
  )

  if (tooLarge) {
    return (
      <SlideMessage
        item={item}
        icon={FileWarningIcon}
        title={t("media.tooLarge")}
        description={t("media.tooLargeHint", {
          size: formatBytes(TEXT_PREVIEW_MAX_BYTES, locale),
        })}
      />
    )
  }
  if (state.status === "error") {
    return (
      <SlideMessage
        item={item}
        icon={FileWarningIcon}
        title={t("media.loadFileFailed")}
        description={t("media.loadFailedHint")}
      >
        <Button
          variant="outline"
          onClick={() => setReloadKey((key) => key + 1)}
        >
          <RotateCwIcon data-icon="inline-start" />
          {t("common.retry")}
        </Button>
      </SlideMessage>
    )
  }

  const text = editing ? draft : saved
  const lines = lineCount(text)
  const gutter = `${Math.max(2, String(lines).length) * 0.62 + 1.75}rem`
  const live = text.length <= LIVE_HIGHLIGHT_MAX_CHARS
  const showPreview = markdown && mode === "preview"

  return (
    <div
      className="absolute inset-0 flex justify-center px-3 sm:px-6"
      style={{ paddingTop: insets.top + 4, paddingBottom: insets.bottom + 8 }}
      aria-hidden={!current}
    >
      <article
        data-no-gesture
        className="relative flex h-full w-full max-w-[60rem] flex-col overflow-hidden rounded-3xl bg-background text-foreground shadow-float ring-1 ring-foreground/10"
      >
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3 sm:px-4">
          {markdown ? (
            <SegmentedControl
              size="sm"
              value={mode}
              onValueChange={setMode}
              aria-label={t("media.viewer")}
              options={[
                { value: "preview", label: t("media.preview"), icon: EyeIcon },
                { value: "source", label: t("media.source"), icon: CodeIcon },
              ]}
            />
          ) : null}
          <span className="truncate numeric text-xs text-muted-foreground">
            {t("media.lines", { count: formatNumber(lines, locale) })} ·{" "}
            {formatBytes(editing ? new Blob([text]).size : item.size, locale)}
          </span>
          {dirty ? (
            <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[0.6875rem] font-medium text-brand-strong">
              {t("media.unsaved")}
            </span>
          ) : null}
          <div className="ml-auto flex items-center gap-1.5">
            {editing ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    dirty ? setConfirmDiscard(true) : setDraft(null)
                  }
                  disabled={saving}
                >
                  {t("common.cancel")}
                </Button>
                <Button
                  size="sm"
                  onClick={() => void save()}
                  disabled={saving || !dirty}
                >
                  {saving ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <CheckIcon data-icon="inline-start" />
                  )}
                  {t("common.save")}
                  <Kbd className="ml-1 hidden h-4.5 bg-primary-foreground/15 px-1 text-[0.625rem] text-primary-foreground sm:inline-flex">
                    {isMac ? "⌘S" : "Ctrl S"}
                  </Kbd>
                </Button>
              </>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                onClick={startEditing}
                disabled={state.status !== "ready"}
              >
                <PencilIcon data-icon="inline-start" />
                {t("media.edit")}
              </Button>
            )}
          </div>
        </header>

        <div
          className="relative min-h-0 flex-1 overflow-auto overscroll-contain"
          tabIndex={editing ? -1 : 0}
          aria-label={t("media.textEditor", { name: item.name })}
        >
          {state.status === "loading" ? (
            <div className="space-y-3 p-6">
              {[72, 58, 88, 40, 66, 80, 52].map((width, index) => (
                <Skeleton
                  key={index}
                  className="h-3.5 rounded-full"
                  style={{ width: `${width}%` }}
                />
              ))}
            </div>
          ) : showPreview ? (
            <div className="px-5 py-8 sm:px-10 sm:py-12">
              {markdownLib ? (
                <MarkdownView
                  module={markdownLib}
                  text={text}
                  folder={parentKey(item.key)}
                />
              ) : null}
            </div>
          ) : (
            <div
              className="relative px-3 py-4 sm:px-5"
              style={{ ["--gutter" as string]: markdown ? "0rem" : gutter }}
            >
              {!editing || live ? (
                <CodeLines text={text} name={item.name} numbered={!markdown} />
              ) : null}
              {editing ? (
                <textarea
                  ref={textareaRef}
                  value={draft}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoComplete="off"
                  aria-label={t("media.textEditor", { name: item.name })}
                  onChange={(event) => setDraft(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (
                      (event.metaKey || event.ctrlKey) &&
                      event.key.toLowerCase() === "s"
                    ) {
                      event.preventDefault()
                      void save()
                    } else if (event.key === "Escape") {
                      event.preventDefault()
                      event.stopPropagation()
                      event.currentTarget.blur()
                    } else if (
                      event.key === "Tab" &&
                      !event.shiftKey &&
                      !event.metaKey &&
                      !event.ctrlKey &&
                      !event.altKey
                    ) {
                      event.preventDefault()
                      const area = event.currentTarget
                      const { selectionStart, selectionEnd } = area
                      area.setRangeText(
                        "\t",
                        selectionStart,
                        selectionEnd,
                        "end"
                      )
                      setDraft(area.value)
                    }
                  }}
                  className={cn(
                    CODE_TEXT,
                    "resize-none border-0 bg-transparent p-0 outline-none",
                    live
                      ? "absolute inset-x-3 inset-y-4 h-[calc(100%-2rem)] w-[calc(100%-1.5rem)] overflow-hidden text-transparent caret-foreground selection:bg-brand/25 selection:text-transparent sm:inset-x-5 sm:w-[calc(100%-2.5rem)]"
                      : "min-h-[60vh] w-full text-foreground"
                  )}
                  style={live ? { paddingLeft: "var(--gutter)" } : undefined}
                />
              ) : null}
            </div>
          )}
        </div>
      </article>

      <AlertDialog
        open={confirmDiscard}
        onOpenChange={(open) => (open ? undefined : setConfirmDiscard(false))}
      >
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("media.discardTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("media.discardDescription", { name: item.name })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("media.keepEditing")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setConfirmDiscard(false)
                setDraft(null)
              }}
            >
              {t("media.discard")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={conflict}
        onOpenChange={(open) => (open ? undefined : setConflict(false))}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("media.conflictTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("media.conflictDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <Button
              variant="outline"
              onClick={() => {
                setConflict(false)
                setDraft(null)
                setReloadKey((key) => key + 1)
              }}
            >
              {t("media.reload")}
            </Button>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void save(true)}
              disabled={saving}
            >
              {t("media.overwrite")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
