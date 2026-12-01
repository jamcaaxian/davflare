import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import {
  ArchiveIcon,
  DicesIcon,
  Link2Icon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react"
import { toast } from "sonner"
import { SHARE_CODE_MAX, type ListItem, type ShareSummary } from "@shared/api"

import { ConfirmDialog } from "@/components/confirm-dialog"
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
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import { NativeSelect } from "@/components/ui/native-select"
import { Spinner } from "@/components/ui/spinner"
import { isApiError } from "@/lib/api"
import { useT } from "@/lib/i18n"

import { sharesQueryOptions, useCreateShare, useRevokeShare } from "../api"
import {
  EXPIRY_PRESETS,
  generateExtractCode,
  resolveExpiryHours,
  validateExtractCode,
  type DurationUnit,
  type ExpiryPreset,
} from "../lib/expiry"
import { copyText } from "../lib/clipboard"
import { ChoiceChips } from "./ChoiceChips"
import { ExpiryBadge } from "./ExpiryBadge"
import { QrPopover } from "./QrPopover"
import { ShareLinkPanel } from "./ShareLinkPanel"

const PRESET_LABELS = {
  "1h": "shares.expiry1h",
  "1d": "shares.expiry1d",
  "7d": "shares.expiry7d",
  "30d": "shares.expiry30d",
  never: "shares.expiryNever",
  custom: "shares.expiryCustom",
} as const

export interface ShareDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** File or folder to share. */
  target: ListItem
}

/** Create a link for one file or folder (expiry, optional extract code), then copy / scan it. */
export function ShareDialog({ open, onOpenChange, target }: ShareDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100svh-2rem)] grid-cols-[minmax(0,1fr)] gap-5 overflow-y-auto sm:max-w-lg">
        {/* The content unmounts when the dialog closes, so every opening starts with a fresh form. */}
        <ShareDialogBody onOpenChange={onOpenChange} target={target} />
      </DialogContent>
    </Dialog>
  )
}

function ShareDialogBody({
  onOpenChange,
  target,
}: Pick<ShareDialogProps, "onOpenChange" | "target">) {
  const t = useT()
  const [preset, setPreset] = React.useState<ExpiryPreset>("7d")
  const [amount, setAmount] = React.useState("")
  const [unit, setUnit] = React.useState<DurationUnit>("days")
  const [code, setCode] = React.useState("")
  const [created, setCreated] = React.useState<ShareSummary | null>(null)
  const [revoking, setRevoking] = React.useState<ShareSummary | null>(null)
  const [attempted, setAttempted] = React.useState(false)

  const create = useCreateShare()
  const revoke = useRevokeShare()
  const sharesQuery = useQuery(sharesQueryOptions())
  const existing = (sharesQuery.data ?? []).filter(
    (share) => share.key === target.key && share.token !== created?.token
  )

  const hours = resolveExpiryHours(preset, amount, unit)
  const codeProblem = validateExtractCode(code)
  const durationInvalid = hours === "invalid"

  async function submit() {
    setAttempted(true)
    if (durationInvalid || codeProblem || create.isPending) return
    try {
      const share = await create.mutateAsync({
        key: target.key,
        expiresInHours: hours,
        extractCode: code.trim() || null,
      })
      setCreated(share)
    } catch (error) {
      toast.error(isApiError(error) ? error.message : t("common.unknownError"))
    }
  }

  function reset() {
    setCreated(null)
    setCode("")
    setAttempted(false)
  }

  return (
    <>
      <DialogHeader className="flex-row items-center gap-3.5">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-brand-strong">
          <Link2Icon className="size-5" />
        </span>
        <div className="min-w-0 space-y-0.5 pr-6">
          <DialogTitle className="truncate">
            {t("shares.dialogTitle", { name: target.name })}
          </DialogTitle>
          <DialogDescription>{t("shares.dialogDescription")}</DialogDescription>
        </div>
      </DialogHeader>

      {created ? (
        <section aria-live="polite" className="space-y-4">
          <div className="space-y-0.5">
            <h3 className="text-sm font-semibold">
              {t("shares.createdTitle")}
            </h3>
            <p className="text-[0.8125rem] text-muted-foreground">
              {t("shares.createdHint")}
            </p>
          </div>
          <ShareLinkPanel url={created.url} code={created.extractCode} />
          <div className="flex items-center justify-between gap-3">
            <ExpiryBadge expiresAt={created.expiresAt} />
            <Button variant="ghost" size="sm" onClick={reset}>
              <PlusIcon data-icon="inline-start" />
              {t("shares.anotherLink")}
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
              {t("shares.expiry")}
            </legend>
            <ChoiceChips
              value={preset}
              onValueChange={setPreset}
              label={t("shares.expiry")}
              options={EXPIRY_PRESETS.map((value) => ({
                value,
                label: t(PRESET_LABELS[value]),
              }))}
            />
            {preset === "custom" ? (
              <Field
                data-invalid={attempted && durationInvalid ? true : undefined}
              >
                <div className="flex gap-2">
                  <Input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    autoFocus
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    aria-label={t("shares.customAmount")}
                    aria-invalid={
                      attempted && durationInvalid ? true : undefined
                    }
                    placeholder={t("shares.customAmount")}
                    className="w-32 numeric"
                  />
                  <NativeSelect
                    value={unit}
                    onChange={(event) =>
                      setUnit(event.target.value as DurationUnit)
                    }
                    aria-label={t("shares.customAmount")}
                  >
                    <option value="hours">{t("shares.unitHours")}</option>
                    <option value="days">{t("shares.unitDays")}</option>
                  </NativeSelect>
                </div>
                {attempted && durationInvalid ? (
                  <FieldError>{t("shares.invalidDuration")}</FieldError>
                ) : null}
              </Field>
            ) : null}
          </fieldset>

          <Field data-invalid={codeProblem ? true : undefined}>
            <FieldLabel htmlFor="share-code">
              {t("shares.codeLabel")}
            </FieldLabel>
            <InputGroup>
              <InputGroupInput
                id="share-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder={t("shares.codePlaceholder")}
                maxLength={SHARE_CODE_MAX + 8}
                autoComplete="off"
                spellCheck={false}
                aria-invalid={codeProblem ? true : undefined}
                className="numeric"
              />
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  onClick={() => setCode(generateExtractCode())}
                >
                  <DicesIcon />
                  {t("shares.codeGenerate")}
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
            {codeProblem ? (
              <FieldError>
                {codeProblem === "short"
                  ? t("shares.codeTooShort")
                  : t("shares.codeTooLong")}
              </FieldError>
            ) : (
              <FieldDescription>{t("shares.codeHint")}</FieldDescription>
            )}
          </Field>

          {target.isDir ? (
            <p className="flex items-start gap-2.5 rounded-2xl bg-surface-sunken px-3.5 py-3 text-[0.8125rem] text-muted-foreground">
              <ArchiveIcon className="mt-0.5 size-4 shrink-0" />
              {t("shares.folderNote")}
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
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? <Spinner data-icon="inline-start" /> : null}
              {t("shares.create")}
            </Button>
          </DialogFooter>
        </form>
      )}

      {existing.length > 0 ? (
        <section
          aria-label={t("shares.existing")}
          className="space-y-2 border-t pt-4"
        >
          <h3 className="text-[0.8125rem] font-medium text-muted-foreground">
            {t("shares.existing")}{" "}
            <span className="numeric">· {existing.length}</span>
          </h3>
          <ul className="space-y-1.5">
            {existing.map((share) => (
              <li
                key={share.token}
                className="flex items-center gap-1.5 rounded-2xl bg-surface-sunken py-1.5 pr-1.5 pl-3"
              >
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
                  <ExpiryBadge expiresAt={share.expiresAt} />
                  {share.extractCode ? (
                    <span className="numeric text-xs text-muted-foreground">
                      {t("shares.withCode", { code: share.extractCode })}
                    </span>
                  ) : null}
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("shares.copyLink")}
                  onClick={() =>
                    void copyText(share.url, t("shares.linkCopied"))
                  }
                >
                  <Link2Icon />
                </Button>
                <QrPopover url={share.url} />
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("shares.revoke")}
                  className="text-muted-foreground hover:text-destructive"
                  onClick={() => setRevoking(share)}
                >
                  <Trash2Icon />
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(next) => (next ? undefined : setRevoking(null))}
        icon={<Trash2Icon />}
        title={t("shares.revokeTitle")}
        description={t("shares.revokeBody", { name: target.name })}
        confirmLabel={t("shares.revoke")}
        onConfirm={async () => {
          if (!revoking) return
          try {
            await revoke.mutateAsync(revoking.token)
            toast.success(t("shares.revoked"))
          } catch (error) {
            toast.error(
              isApiError(error) ? error.message : t("common.unknownError")
            )
            throw error
          }
        }}
      />
    </>
  )
}
