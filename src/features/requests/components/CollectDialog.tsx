import * as React from "react"
import { InboxIcon, PlusIcon } from "lucide-react"
import { toast } from "sonner"
import {
  COLLECT_MAX_EXPIRY_HOURS,
  COLLECT_NOTE_MAX,
  type CollectView,
} from "@shared/api"

import { Button } from "@/components/ui/button"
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
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { ChoiceChips, ShareLinkPanel } from "@/features/shares"
import { isApiError } from "@/lib/api"
import { formatBytes } from "@/lib/format"
import { useLocale, useT } from "@/lib/i18n"
import { basename } from "@/lib/paths"

import { useCreateRequest } from "../api"
import { resolveCollectHours, type CollectPreset } from "../lib/expiry"

const PRESET_LABELS = {
  "1h": "requests.expiry1h",
  "1d": "requests.expiry1d",
  "3d": "requests.expiry3d",
  "7d": "requests.expiry7d",
  custom: "requests.expiryCustom",
} as const
const PRESETS = ["1h", "1d", "3d", "7d", "custom"] as const

export interface CollectDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Destination folder key ("" = root). */
  folder: string
}

/** Make an upload-only link for a folder: expiry (≤ 168 h) and a note shown to uploaders. */
export function CollectDialog({
  open,
  onOpenChange,
  folder,
}: CollectDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100svh-2rem)] grid-cols-[minmax(0,1fr)] gap-5 overflow-y-auto sm:max-w-lg">
        {/* The content unmounts when the dialog closes, so every opening starts with a fresh form. */}
        <CollectDialogBody onOpenChange={onOpenChange} folder={folder} />
      </DialogContent>
    </Dialog>
  )
}

function CollectDialogBody({
  onOpenChange,
  folder,
}: Pick<CollectDialogProps, "onOpenChange" | "folder">) {
  const t = useT()
  const locale = useLocale()
  const create = useCreateRequest()
  const [preset, setPreset] = React.useState<CollectPreset>("7d")
  const [hours, setHours] = React.useState("")
  const [note, setNote] = React.useState("")
  const [attempted, setAttempted] = React.useState(false)
  const [created, setCreated] = React.useState<CollectView | null>(null)

  const resolved = resolveCollectHours(preset, hours)
  const invalid = resolved === "invalid"
  const folderName = folder ? basename(folder) : t("requests.rootFolder")

  async function submit() {
    setAttempted(true)
    if (invalid || create.isPending) return
    try {
      setCreated(
        await create.mutateAsync({
          folder,
          expiresInHours: resolved,
          note: note.trim() || undefined,
        })
      )
    } catch (error) {
      toast.error(isApiError(error) ? error.message : t("common.unknownError"))
    }
  }

  return (
    <>
      <DialogHeader className="flex-row items-center gap-3.5">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-brand-strong">
          <InboxIcon className="size-5" />
        </span>
        <div className="min-w-0 space-y-0.5 pr-6">
          <DialogTitle className="truncate">
            {t("requests.dialogTitle", { name: folderName })}
          </DialogTitle>
          <DialogDescription>
            {t("requests.dialogDescription")}
          </DialogDescription>
        </div>
      </DialogHeader>

      {created ? (
        <section aria-live="polite" className="space-y-4">
          <div className="space-y-0.5">
            <h3 className="text-sm font-semibold">
              {t("requests.createdTitle")}
            </h3>
            <p className="text-[0.8125rem] text-muted-foreground">
              {t("requests.createdHint")}
            </p>
          </div>
          <ShareLinkPanel url={created.url} />
          <p className="rounded-2xl bg-surface-sunken px-3.5 py-3 text-[0.8125rem] text-muted-foreground">
            {t("requests.limits", {
              file: formatBytes(created.limits.maxFileBytes, locale),
              files: created.limits.maxFiles,
              total: formatBytes(created.limits.maxTotalBytes, locale),
            })}
          </p>
          <div className="flex justify-end">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setCreated(null)
                setNote("")
                setAttempted(false)
              }}
            >
              <PlusIcon data-icon="inline-start" />
              {t("requests.another")}
            </Button>
          </div>
        </section>
      ) : (
        <form
          className="grid gap-5"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <fieldset className="grid gap-2.5">
            <legend className="mb-2.5 text-sm font-medium">
              {t("requests.expiry")}
            </legend>
            <ChoiceChips
              value={preset}
              onValueChange={setPreset}
              label={t("requests.expiry")}
              options={PRESETS.map((value) => ({
                value,
                label: t(PRESET_LABELS[value]),
              }))}
            />
            {preset === "custom" ? (
              <Field data-invalid={attempted && invalid ? true : undefined}>
                <div className="flex items-center gap-2.5">
                  <Input
                    type="number"
                    inputMode="decimal"
                    min={1}
                    max={COLLECT_MAX_EXPIRY_HOURS}
                    step="any"
                    autoFocus
                    value={hours}
                    onChange={(event) => setHours(event.target.value)}
                    aria-label={t("requests.customHours")}
                    aria-invalid={attempted && invalid ? true : undefined}
                    className="w-28 numeric"
                  />
                  <span className="text-sm text-muted-foreground">
                    {t("requests.unitHours")}
                  </span>
                </div>
                {attempted && invalid ? (
                  <FieldError>{t("requests.invalidHours")}</FieldError>
                ) : null}
              </Field>
            ) : null}
          </fieldset>

          <Field>
            <FieldLabel htmlFor="request-note">
              {t("requests.noteLabel")}
            </FieldLabel>
            <Textarea
              id="request-note"
              value={note}
              maxLength={COLLECT_NOTE_MAX}
              onChange={(event) => setNote(event.target.value)}
              placeholder={t("requests.notePlaceholder")}
              rows={3}
              className="resize-none"
            />
            <FieldDescription>
              {t("requests.noteHint", { max: COLLECT_NOTE_MAX })}
            </FieldDescription>
          </Field>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? <Spinner data-icon="inline-start" /> : null}
              {t("requests.createLink")}
            </Button>
          </DialogFooter>
        </form>
      )}
    </>
  )
}
