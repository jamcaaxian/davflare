import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowLeftIcon,
  BotIcon,
  CheckIcon,
  FolderIcon,
  MonitorSmartphoneIcon,
  ShieldAlertIcon,
  TerminalSquareIcon,
  XIcon,
} from "lucide-react"
import type { CreateTokenResponse, TokenKind, TokenScope } from "@shared/api"

import { QrCode } from "@/features/shares"
import { SegmentedControl } from "@/components/segmented-control"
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
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { isApiError, tokensApi } from "@/lib/api"
import { appOrigin } from "@/lib/paths"
import { configQueryOptions } from "@/lib/config"
import { useT, type MessageKey } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { tokensQueryKey } from "../api"
import { tokenWizard, type TokenPurpose } from "../index"
import { webdavEndpoint } from "../integrations"
import { CopyField } from "./copy"
import { FolderPicker } from "./FolderPicker"
import { Callout, IconTile } from "./SettingsLayout"

interface Purpose {
  id: TokenPurpose
  label: MessageKey
  hint: MessageKey
  placeholder: MessageKey
  icon: React.ComponentType<{ className?: string }>
  tone: string
  scopes: TokenScope[]
  kind: TokenKind
}

export const PURPOSES: readonly Purpose[] = [
  {
    id: "api",
    label: "settings.purposeApi",
    hint: "settings.purposeApiHint",
    placeholder: "settings.tokenNamePlaceholderApi",
    icon: TerminalSquareIcon,
    tone: "--kind-archive",
    scopes: ["api"],
    kind: "api",
  },
  {
    id: "mcp",
    label: "settings.purposeMcp",
    hint: "settings.purposeMcpHint",
    placeholder: "settings.tokenNamePlaceholderMcp",
    icon: BotIcon,
    tone: "--kind-code",
    scopes: ["mcp"],
    kind: "api",
  },
  {
    id: "device",
    label: "settings.purposeDevice",
    hint: "settings.purposeDeviceHint",
    placeholder: "settings.tokenNamePlaceholderDevice",
    icon: MonitorSmartphoneIcon,
    tone: "--kind-folder",
    scopes: ["webdav"],
    kind: "device",
  },
]

const SCOPES: ReadonlyArray<[TokenScope, MessageKey, MessageKey]> = [
  ["api", "settings.scopeApi", "settings.scopeApiHint"],
  ["mcp", "settings.scopeMcp", "settings.scopeMcpHint"],
  ["webdav", "settings.scopeWebdav", "settings.scopeWebdavHint"],
]

type Expiry = "never" | "7d" | "30d" | "90d" | "1y"
const EXPIRY_HOURS: Record<Expiry, number | null> = {
  never: null,
  "7d": 168,
  "30d": 720,
  "90d": 2160,
  "1y": 8760,
}

type Step = "purpose" | "details" | "done"

interface Draft {
  purpose: Purpose
  name: string
  scopes: TokenScope[]
  readOnly: boolean
  root: string | null
  expiry: Expiry
}

function draftFor(purpose: Purpose): Draft {
  return {
    purpose,
    name: "",
    scopes: [...purpose.scopes],
    readOnly: false,
    root: null,
    expiry: "never",
  }
}

/** The "new access token" dialog; open it with `tokenWizard.open({ purpose? })`. */
export function TokenWizard() {
  const t = useT()
  const queryClient = useQueryClient()
  const { isOpen, payload } = tokenWizard.use()
  const config = useQuery(configQueryOptions())
  const [step, setStep] = React.useState<Step>("purpose")
  const [draft, setDraft] = React.useState<Draft>(() => draftFor(PURPOSES[0]))
  const [presetPurpose, setPresetPurpose] = React.useState(false)
  const [picking, setPicking] = React.useState(false)
  const [touched, setTouched] = React.useState(false)
  const [created, setCreated] = React.useState<CreateTokenResponse | null>(null)

  // Fresh state every time the dialog opens (a purpose may be preset by the caller). Adjusted during
  // render, keyed on the payload object that `tokenWizard.open()` creates for each opening.
  const [openedFor, setOpenedFor] = React.useState<unknown>(null)
  if (isOpen && payload !== openedFor) {
    const preset = PURPOSES.find((purpose) => purpose.id === payload?.purpose)
    setOpenedFor(payload)
    setDraft(draftFor(preset ?? PURPOSES[0]))
    setStep(preset ? "details" : "purpose")
    setPresetPurpose(Boolean(preset))
    setPicking(false)
    setTouched(false)
    setCreated(null)
  }

  const create = useMutation({
    mutationFn: () =>
      tokensApi.create({
        name: draft.name.trim(),
        scopes: draft.scopes,
        readOnly: draft.readOnly || undefined,
        root: draft.root || null,
        kind: draft.purpose.kind,
        expiresInHours: EXPIRY_HOURS[draft.expiry],
      }),
    onSuccess: (token) => {
      setCreated(token)
      setStep("done")
      void queryClient.invalidateQueries({ queryKey: tokensQueryKey })
    },
  })

  const nameError =
    touched && !draft.name.trim() ? t("settings.nameRequired") : null
  const scopesError =
    draft.scopes.length === 0 ? t("settings.scopesRequired") : null

  function submit(event: React.FormEvent) {
    event.preventDefault()
    setTouched(true)
    if (!draft.name.trim() || draft.scopes.length === 0 || create.isPending)
      return
    create.mutate()
  }

  const origin = appOrigin()
  const username = config.data?.username ?? ""
  const isDevice = created?.scopes.includes("webdav") ?? false
  const qrValue = created
    ? isDevice
      ? `WebDAV: ${webdavEndpoint(origin)}\nUsername: ${username}\nPassword: ${created.key}`
      : created.key
    : ""

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && tokenWizard.close()}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg"
        showCloseButton={step !== "done"}
      >
        {step === "purpose" ? (
          <>
            <DialogHeader>
              <DialogTitle>{t("settings.wizardTitle")}</DialogTitle>
              <DialogDescription>
                {t("settings.wizardPurposeHint")}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-2.5" role="list">
              {PURPOSES.map((purpose) => (
                <button
                  key={purpose.id}
                  type="button"
                  role="listitem"
                  onClick={() => {
                    setDraft(draftFor(purpose))
                    setStep("details")
                  }}
                  className="group/purpose flex items-center gap-4 rounded-3xl bg-surface p-4 text-left ring-1 ring-foreground/[0.06] transition-[box-shadow,background-color] duration-150 outline-none hover:bg-card hover:shadow-card focus-visible:ring-3 focus-visible:ring-ring/30"
                >
                  <IconTile icon={purpose.icon} tone={purpose.tone} size="lg" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">
                      {t(purpose.label)}
                    </span>
                    <span className="block text-[0.8125rem] text-muted-foreground">
                      {t(purpose.hint)}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </>
        ) : null}

        {step === "details" ? (
          <form onSubmit={submit} noValidate className="grid gap-6">
            <DialogHeader>
              <div className="flex items-center gap-3">
                <IconTile icon={draft.purpose.icon} tone={draft.purpose.tone} />
                <div className="min-w-0">
                  <DialogTitle>{t(draft.purpose.label)}</DialogTitle>
                  <DialogDescription>{t(draft.purpose.hint)}</DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <Field data-invalid={nameError ? true : undefined}>
              <FieldLabel htmlFor="token-name">
                {t("settings.tokenName")}
              </FieldLabel>
              <Input
                id="token-name"
                autoFocus
                maxLength={64}
                placeholder={t(draft.purpose.placeholder)}
                value={draft.name}
                aria-invalid={nameError ? true : undefined}
                onChange={(event) =>
                  setDraft({ ...draft, name: event.target.value })
                }
              />
              {nameError ? <FieldError>{nameError}</FieldError> : null}
            </Field>

            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-medium">
                {t("settings.permissions")}
              </legend>
              <div className="divide-y divide-border/60 overflow-hidden rounded-2xl ring-1 ring-foreground/[0.07]">
                {SCOPES.map(([scope, label, hint]) => {
                  const checked = draft.scopes.includes(scope)
                  return (
                    <label
                      key={scope}
                      className="flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50"
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(next) =>
                          setDraft({
                            ...draft,
                            scopes: next
                              ? [...draft.scopes, scope]
                              : draft.scopes.filter((s) => s !== scope),
                          })
                        }
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">
                          {t(label)}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {t(hint)}
                        </span>
                      </span>
                    </label>
                  )
                })}
                <label className="flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">
                      {t("settings.readOnly")}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {t("settings.readOnlyHint")}
                    </span>
                  </span>
                  <Switch
                    checked={draft.readOnly}
                    onCheckedChange={(readOnly) =>
                      setDraft({ ...draft, readOnly })
                    }
                  />
                </label>
              </div>
              {scopesError && touched ? (
                <p className="px-1 text-xs text-destructive">{scopesError}</p>
              ) : null}
            </fieldset>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium">
                    {t("settings.rootLabel")}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {t("settings.rootHint")}
                  </div>
                </div>
                {draft.root ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setDraft({ ...draft, root: null })}
                  >
                    <XIcon data-icon="inline-start" />
                    {t("settings.wholeDrive")}
                  </Button>
                ) : null}
              </div>
              {picking ? (
                <FolderPicker
                  initial={draft.root}
                  onPick={(folder) => {
                    setDraft({ ...draft, root: folder || null })
                    setPicking(false)
                  }}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setPicking(true)}
                  className="flex w-full items-center gap-2.5 rounded-2xl bg-surface-sunken px-3.5 py-2.5 text-left text-sm ring-1 ring-foreground/[0.05] transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/30"
                >
                  <FolderIcon className="size-4 text-(--kind-folder)" />
                  <span
                    className={cn(
                      "min-w-0 flex-1 truncate",
                      draft.root
                        ? "font-mono text-[0.8125rem]"
                        : "text-muted-foreground"
                    )}
                  >
                    {draft.root ? `/${draft.root}` : t("settings.wholeDrive")}
                  </span>
                  <span className="text-xs font-medium text-brand-strong">
                    {t("settings.chooseFolder")}
                  </span>
                </button>
              )}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-sm font-medium">
                {t("settings.expiry")}
              </span>
              <SegmentedControl<Expiry>
                size="sm"
                aria-label={t("settings.expiry")}
                value={draft.expiry}
                onValueChange={(expiry) => setDraft({ ...draft, expiry })}
                options={[
                  { value: "never", label: t("settings.expiryNever") },
                  { value: "7d", label: t("settings.expiry7d") },
                  { value: "30d", label: t("settings.expiry30d") },
                  { value: "90d", label: t("settings.expiry90d") },
                  { value: "1y", label: t("settings.expiry1y") },
                ]}
              />
            </div>

            {create.isError ? (
              <Callout tone="danger">
                {t("settings.createFailed", {
                  message: isApiError(create.error)
                    ? create.error.message
                    : t("common.unknownError"),
                })}
              </Callout>
            ) : null}

            <DialogFooter>
              {!presetPurpose ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="sm:mr-auto"
                  onClick={() => setStep("purpose")}
                >
                  <ArrowLeftIcon data-icon="inline-start" />
                  {t("common.back")}
                </Button>
              ) : null}
              <Button type="submit" disabled={create.isPending}>
                {create.isPending ? <Spinner /> : null}
                {t(
                  create.isPending
                    ? "settings.creating"
                    : "settings.createToken"
                )}
              </Button>
            </DialogFooter>
          </form>
        ) : null}

        {step === "done" && created ? (
          <>
            <DialogHeader>
              <div className="mx-auto mb-1 flex size-12 animate-in items-center justify-center rounded-full bg-success/15 text-success duration-300 zoom-in-50">
                <CheckIcon className="size-6" strokeWidth={2.5} />
              </div>
              <DialogTitle className="text-center">
                {t("settings.revealTitle")}
              </DialogTitle>
              <DialogDescription className="text-center">
                {created.name}
              </DialogDescription>
            </DialogHeader>

            <Callout tone="warning" icon={ShieldAlertIcon}>
              {t("settings.revealWarning")}
            </Callout>

            <div className="grid gap-5 sm:grid-cols-[1fr_9.5rem] sm:items-start">
              <div className="space-y-3">
                <CopyField label={t("settings.token")} value={created.key} />
                {isDevice ? (
                  <>
                    <CopyField
                      label={t("settings.serverUrl")}
                      value={webdavEndpoint(origin)}
                    />
                    {username ? (
                      <CopyField
                        label={t("settings.username")}
                        value={username}
                      />
                    ) : null}
                    <p className="px-1 text-xs text-muted-foreground">
                      {t("settings.passwordIsToken")}
                    </p>
                  </>
                ) : null}
              </div>
              <div className="flex flex-col items-center gap-2">
                <QrCode
                  value={qrValue}
                  size={132}
                  label={t("settings.qrCode")}
                />
                <p className="text-center text-[0.6875rem] leading-snug text-muted-foreground">
                  {t("settings.qrHint")}
                </p>
              </div>
            </div>

            <DialogFooter>
              <Button
                className="w-full sm:w-auto"
                onClick={() => tokenWizard.close()}
              >
                {t("settings.done")}
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
