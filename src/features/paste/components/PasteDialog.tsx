import * as React from "react"
import { useQueryClient } from "@tanstack/react-query"
import { ClipboardPasteIcon, DicesIcon, PlusIcon } from "lucide-react"
import { toast } from "sonner"
import { SHARE_CODE_MAX, type ShareSummary } from "@shared/api"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import { Kbd } from "@/components/ui/kbd"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { folderQueryKey } from "@/features/files"
import {
  ChoiceChips,
  ShareLinkPanel,
  generateExtractCode,
  resolveExpiryHours,
  useCreateShare,
  validateExtractCode,
  type ExpiryPreset,
} from "@/features/shares"
import { isApiError } from "@/lib/api"
import { formatBytes } from "@/lib/format"
import { translate, useLocale, useT } from "@/lib/i18n"
import { basename } from "@/lib/paths"
import { cn } from "@/lib/utils"

import {
  PASTE_MAX_BYTES,
  checkPasteName,
  createPasteFile,
  defaultPasteName,
  utf8Length,
  withTxt,
  type NameProblem,
} from "../lib/paste"

const isMac =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)

const PRESETS = [
  { value: "1d", label: "paste.expiry1d" },
  { value: "7d", label: "paste.expiry7d" },
  { value: "30d", label: "paste.expiry30d" },
  { value: "never", label: "paste.expiryNever" },
] as const

const NAME_PROBLEMS: Record<
  NameProblem,
  "paste.nameEmpty" | "paste.nameSlash" | "paste.nameDots" | "paste.nameLong"
> = {
  empty: "paste.nameEmpty",
  slash: "paste.nameSlash",
  dots: "paste.nameDots",
  long: "paste.nameLong",
}

export interface PasteDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Folder the .txt is written to ("" = root). */
  folder: string
}

/** Quick paste: text → a new .txt in `folder` (never overwriting) → a share link with QR code. */
export function PasteDialog({ open, onOpenChange, folder }: PasteDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100svh-2rem)] grid-cols-[minmax(0,1fr)] gap-5 overflow-y-auto sm:max-w-xl">
        {/* The content unmounts when the dialog closes, so every opening starts with a fresh form. */}
        <PasteDialogBody onOpenChange={onOpenChange} folder={folder} />
      </DialogContent>
    </Dialog>
  )
}

function PasteDialogBody({
  onOpenChange,
  folder,
}: Pick<PasteDialogProps, "onOpenChange" | "folder">) {
  const t = useT()
  const locale = useLocale()
  const client = useQueryClient()
  const createShare = useCreateShare()
  const [text, setText] = React.useState("")
  const [name, setName] = React.useState(() =>
    defaultPasteName(new Date(), translate("paste.defaultName"))
  )
  const [preset, setPreset] = React.useState<ExpiryPreset>("7d")
  const [code, setCode] = React.useState("")
  const [pending, setPending] = React.useState(false)
  const [savedKey, setSavedKey] = React.useState<string | null>(null)
  const [share, setShare] = React.useState<ShareSummary | null>(null)
  const [attempted, setAttempted] = React.useState(false)

  const bytes = utf8Length(text)
  const tooLarge = bytes > PASTE_MAX_BYTES
  const nameProblem = checkPasteName(name)
  const codeProblem = validateExtractCode(code)
  const folderName = folder ? basename(folder) : t("files.root")
  const blocked =
    text.trim() === "" ||
    tooLarge ||
    nameProblem !== null ||
    codeProblem !== null

  async function submit() {
    setAttempted(true)
    if (blocked || pending) return
    setPending(true)
    let key = savedKey
    try {
      if (!key) {
        key = await createPasteFile(folder, withTxt(name), text)
        setSavedKey(key)
        void client.invalidateQueries({ queryKey: folderQueryKey(folder) })
      }
      const hours = resolveExpiryHours(preset, "", "hours")
      const created = await createShare.mutateAsync({
        key,
        expiresInHours: hours === "invalid" ? null : hours,
        extractCode: code.trim() || null,
      })
      setShare(created)
    } catch (error) {
      toast.error(isApiError(error) ? error.message : t("common.unknownError"))
    } finally {
      setPending(false)
    }
  }

  const savedName = savedKey ? basename(savedKey) : ""

  return (
    <>
      <DialogHeader className="flex-row items-center gap-3.5">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-kind-text/10 text-kind-text">
          <ClipboardPasteIcon className="size-5" />
        </span>
        <div className="min-w-0 space-y-0.5 pr-6">
          <DialogTitle>{t("paste.title")}</DialogTitle>
          <DialogDescription className="truncate">
            {t("paste.dialogDescription", { folder: folderName })}
          </DialogDescription>
        </div>
      </DialogHeader>

      {share ? (
        <section aria-live="polite" className="space-y-4">
          <div className="space-y-0.5">
            <h3 className="text-sm font-semibold">{t("paste.readyTitle")}</h3>
            <p className="truncate numeric text-[0.8125rem] text-muted-foreground">
              {t("paste.savedAs", { name: savedName })}
            </p>
          </div>
          <ShareLinkPanel url={share.url} code={share.extractCode} />
          <div className="flex justify-between gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setShare(null)
                setSavedKey(null)
                setText("")
                setCode("")
                setName(defaultPasteName(new Date(), t("paste.defaultName")))
                setAttempted(false)
              }}
            >
              <PlusIcon data-icon="inline-start" />
              {t("paste.another")}
            </Button>
            <Button onClick={() => onOpenChange(false)}>
              {t("common.done")}
            </Button>
          </div>
        </section>
      ) : (
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <div className="space-y-2">
            <Textarea
              autoFocus
              value={text}
              disabled={savedKey !== null}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault()
                  void submit()
                }
              }}
              placeholder={t("paste.textPlaceholder")}
              aria-label={t("paste.textLabel")}
              aria-invalid={
                tooLarge || (attempted && text.trim() === "") ? true : undefined
              }
              className="field-sizing-fixed h-[min(16rem,36svh)] resize-none bg-surface-sunken font-mono text-[0.8125rem] leading-6"
            />
            <div className="flex items-center justify-between gap-3 px-1 text-xs">
              <span
                className={cn(
                  "min-w-0 truncate",
                  tooLarge || (attempted && text.trim() === "")
                    ? "text-destructive"
                    : "text-muted-foreground"
                )}
                aria-live="polite"
              >
                {tooLarge
                  ? t("paste.tooLarge", {
                      max: formatBytes(PASTE_MAX_BYTES, locale),
                    })
                  : attempted && text.trim() === ""
                    ? t("paste.empty")
                    : ""}
              </span>
              <span
                data-testid="paste-size"
                className={cn(
                  "shrink-0 numeric",
                  tooLarge ? "text-destructive" : "text-muted-foreground"
                )}
              >
                {t("paste.size", {
                  used: formatBytes(bytes, locale) || "0 B",
                  max: formatBytes(PASTE_MAX_BYTES, locale),
                })}
              </span>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <fieldset className="grid min-w-0 content-start gap-2">
              <legend className="mb-2 text-sm font-medium">
                {t("paste.expiry")}
              </legend>
              <ChoiceChips
                value={preset}
                onValueChange={setPreset}
                label={t("paste.expiry")}
                options={PRESETS.map((option) => ({
                  value: option.value,
                  label: t(option.label),
                }))}
                className="gap-1.5 [&>button]:px-3"
              />
            </fieldset>
            <Field data-invalid={codeProblem ? true : undefined}>
              <FieldLabel htmlFor="paste-code">{t("paste.code")}</FieldLabel>
              <InputGroup>
                <InputGroupInput
                  id="paste-code"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  placeholder={t("paste.codePlaceholder")}
                  maxLength={SHARE_CODE_MAX + 8}
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={codeProblem ? true : undefined}
                  className="numeric"
                />
                <InputGroupAddon align="inline-end">
                  <InputGroupButton
                    onClick={() => setCode(generateExtractCode())}
                    aria-label={t("paste.codeGenerate")}
                  >
                    <DicesIcon />
                    {t("paste.codeGenerate")}
                  </InputGroupButton>
                </InputGroupAddon>
              </InputGroup>
              {codeProblem ? (
                <FieldError>{t("paste.codeShort")}</FieldError>
              ) : null}
            </Field>
          </div>

          <Field data-invalid={nameProblem ? true : undefined}>
            <FieldLabel htmlFor="paste-name">{t("paste.fileName")}</FieldLabel>
            <Input
              id="paste-name"
              value={name}
              disabled={savedKey !== null}
              onChange={(event) => setName(event.target.value)}
              aria-invalid={nameProblem ? true : undefined}
              autoComplete="off"
              spellCheck={false}
              className="numeric"
            />
            {nameProblem ? (
              <FieldError>{t(NAME_PROBLEMS[nameProblem])}</FieldError>
            ) : null}
          </Field>

          {savedKey ? (
            <p className="rounded-2xl bg-surface-sunken px-3.5 py-3 text-[0.8125rem] text-muted-foreground">
              {t("paste.saveOnly", { name: savedName })}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={pending || (attempted && blocked)}>
              {pending ? <Spinner data-icon="inline-start" /> : null}
              {pending
                ? t("paste.creating")
                : savedKey
                  ? t("paste.retryLink")
                  : t("paste.create")}
              {!pending ? (
                <Kbd className="ml-1 hidden bg-primary-foreground/15 text-primary-foreground sm:inline-flex">
                  {isMac ? "⌘↵" : "Ctrl ↵"}
                </Kbd>
              ) : null}
            </Button>
          </DialogFooter>
        </form>
      )}
    </>
  )
}
