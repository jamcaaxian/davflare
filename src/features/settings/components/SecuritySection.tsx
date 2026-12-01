import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  browserSupportsWebAuthn,
  startRegistration,
  WebAuthnError,
} from "@simplewebauthn/browser"
import {
  FingerprintIcon,
  KeyRoundIcon,
  LaptopIcon,
  MonitorIcon,
  PencilIcon,
  PlusIcon,
  SmartphoneIcon,
  TabletIcon,
  Trash2Icon,
} from "lucide-react"
import { toast } from "sonner"
import type { PasskeySummary, SessionSummary } from "@shared/api"

import { ConfirmDialog } from "@/components/confirm-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { authApi, isApiError } from "@/lib/api"
import { formatRelativeTime } from "@/lib/format"
import { useLocale, useT } from "@/lib/i18n"

import {
  passkeysApi,
  passkeysQueryKey,
  passkeysQueryOptions,
  sessionsQueryKey,
  sessionsQueryOptions,
} from "../api"
import { deviceLabel, parseUserAgent, type DeviceKind } from "../user-agent"
import {
  IconTile,
  SectionHeader,
  SettingsGroup,
  SettingsRow,
} from "./SettingsLayout"

const DEVICE_ICON: Record<
  DeviceKind,
  React.ComponentType<{ className?: string }>
> = {
  phone: SmartphoneIcon,
  tablet: TabletIcon,
  desktop: LaptopIcon,
  unknown: MonitorIcon,
}

function Rows({ count = 2 }: { count?: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex items-center gap-3.5 px-5 py-4">
          <Skeleton className="size-9 rounded-xl" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-36 rounded-full" />
            <Skeleton className="h-3 w-56 max-w-full rounded-full" />
          </div>
        </div>
      ))}
    </>
  )
}

/* ---------------------------------------------------------------------------------------------- */
/* Passkeys                                                                                       */

/** Register a passkey on this device; returns null when the user cancelled the system prompt. */
export async function registerPasskey(): Promise<PasskeySummary | null> {
  const optionsJSON = await passkeysApi.registrationOptions()
  let response
  try {
    response = await startRegistration({ optionsJSON })
  } catch (error) {
    if (
      error instanceof Error &&
      (error.name === "NotAllowedError" || error.name === "AbortError")
    )
      return null
    throw error
  }
  const name = deviceLabel(parseUserAgent(navigator.userAgent)) ?? "Passkey"
  return passkeysApi.verifyRegistration({ response, name })
}

function PasskeysGroup() {
  const t = useT()
  const locale = useLocale()
  const queryClient = useQueryClient()
  const supported = React.useMemo(() => browserSupportsWebAuthn(), [])
  const passkeys = useQuery(passkeysQueryOptions())
  const [renaming, setRenaming] = React.useState<PasskeySummary | null>(null)
  const [deleting, setDeleting] = React.useState<PasskeySummary | null>(null)
  const [name, setName] = React.useState("")

  const add = useMutation({
    mutationFn: registerPasskey,
    onSuccess: (passkey) => {
      if (!passkey) return
      void queryClient.invalidateQueries({ queryKey: passkeysQueryKey })
      toast.success(t("settings.passkeyAdded"))
    },
    onError: (error) => {
      if (
        error instanceof WebAuthnError &&
        error.code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED"
      ) {
        toast.info(t("settings.passkeyExists"))
        return
      }
      const message =
        isApiError(error) || error instanceof Error
          ? error.message
          : t("common.unknownError")
      toast.error(t("settings.passkeyFailed", { message }))
    },
  })

  const rename = useMutation({
    mutationFn: ({ id, value }: { id: string; value: string }) =>
      passkeysApi.rename(id, value),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: passkeysQueryKey })
      toast.success(t("settings.passkeyRenamed"))
      setRenaming(null)
    },
    onError: () => toast.error(t("common.unknownError")),
  })

  const remove = useMutation({
    mutationFn: (passkey: PasskeySummary) => passkeysApi.remove(passkey.id),
    onSuccess: (_result, passkey) => {
      queryClient.setQueryData(
        passkeysQueryKey,
        (data: { passkeys: PasskeySummary[] } | undefined) =>
          data
            ? {
                passkeys: data.passkeys.filter(
                  (item) => item.id !== passkey.id
                ),
              }
            : data
      )
      toast.success(t("settings.passkeyDeleted"))
    },
    onError: () => toast.error(t("common.unknownError")),
  })

  const list = passkeys.data?.passkeys ?? []

  return (
    <SettingsGroup
      title={t("settings.passkeysTitle")}
      description={
        <>
          {t("settings.passkeysHint")}{" "}
          {t("settings.passkeyDomain", { host: window.location.hostname })}
        </>
      }
      actions={
        supported ? (
          <Button
            size="sm"
            onClick={() => add.mutate()}
            disabled={add.isPending}
          >
            {add.isPending ? (
              <Spinner />
            ) : (
              <PlusIcon data-icon="inline-start" />
            )}
            {t(
              add.isPending ? "settings.addingPasskey" : "settings.addPasskey"
            )}
          </Button>
        ) : null
      }
    >
      {!supported ? (
        <p className="px-5 py-6 text-sm text-muted-foreground">
          {t("settings.passkeysUnsupported")}
        </p>
      ) : passkeys.isPending ? (
        <Rows count={1} />
      ) : list.length === 0 ? (
        <div className="flex items-center gap-4 px-5 py-5">
          <IconTile icon={FingerprintIcon} tone="--kind-image" size="lg" />
          <p className="text-sm text-pretty text-muted-foreground">
            {t("settings.passkeysEmpty")}
          </p>
        </div>
      ) : (
        list.map((passkey) => (
          <div key={passkey.id} className="flex items-center gap-3.5 px-5 py-4">
            <IconTile icon={FingerprintIcon} tone="--kind-image" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="truncate font-medium">{passkey.name}</span>
                <Badge variant="secondary">
                  {t(
                    passkey.deviceType === "multiDevice"
                      ? "settings.passkeySynced"
                      : "settings.passkeyThisDevice"
                  )}
                </Badge>
              </div>
              <p className="mt-1 truncate numeric text-[0.8125rem] text-muted-foreground">
                {[
                  t("settings.addedAgo", {
                    time: formatRelativeTime(passkey.createdAt, locale),
                  }),
                  passkey.lastUsedAt
                    ? t("settings.lastUsedAgo", {
                        time: formatRelativeTime(passkey.lastUsedAt, locale),
                      })
                    : t("settings.neverUsed"),
                ].join(" · ")}
              </p>
            </div>
            <div className="flex shrink-0 items-center">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("settings.passkeyRename")}
                onClick={() => {
                  setName(passkey.name)
                  setRenaming(passkey)
                }}
              >
                <PencilIcon />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("common.delete")}
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => setDeleting(passkey)}
              >
                <Trash2Icon />
              </Button>
            </div>
          </div>
        ))
      )}

      <Dialog
        open={renaming !== null}
        onOpenChange={(open) => !open && setRenaming(null)}
      >
        <DialogContent className="sm:max-w-sm">
          <form
            className="grid gap-5"
            onSubmit={(event) => {
              event.preventDefault()
              if (renaming && name.trim())
                rename.mutate({ id: renaming.id, value: name.trim() })
            }}
          >
            <DialogHeader>
              <DialogTitle>{t("settings.passkeyRenameTitle")}</DialogTitle>
            </DialogHeader>
            <Input
              autoFocus
              maxLength={64}
              aria-label={t("settings.tokenName")}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <DialogFooter>
              <Button type="submit" disabled={!name.trim() || rename.isPending}>
                {rename.isPending ? <Spinner /> : null}
                {t("common.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={
          deleting
            ? t("settings.passkeyDeleteTitle", { name: deleting.name })
            : ""
        }
        description={t("settings.passkeyDeleteDescription")}
        confirmLabel={t("common.delete")}
        onConfirm={async () => {
          if (deleting) await remove.mutateAsync(deleting)
        }}
      />
    </SettingsGroup>
  )
}

/* ---------------------------------------------------------------------------------------------- */
/* Sessions                                                                                       */

function SessionRow({
  session,
  onSignOut,
}: {
  session: SessionSummary
  onSignOut: () => void
}) {
  const t = useT()
  const locale = useLocale()
  const info = parseUserAgent(session.userAgent)
  const Icon = DEVICE_ICON[info.kind]
  const meta = [
    t("settings.activeAgo", {
      time: formatRelativeTime(session.lastSeenAt, locale),
    }),
    t("settings.signedInAgo", {
      time: formatRelativeTime(session.createdAt, locale),
    }),
    session.ip,
  ].filter(Boolean)
  return (
    <div className="flex items-center gap-3.5 px-5 py-4">
      <IconTile
        icon={Icon}
        tone={session.current ? "--brand" : "--kind-text"}
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="truncate font-medium">
            {deviceLabel(info) ?? t("settings.unknownDevice")}
          </span>
          {session.current ? (
            <Badge className="bg-brand-soft text-brand-strong">
              {t("settings.thisDevice")}
            </Badge>
          ) : null}
        </div>
        <p className="mt-1 truncate numeric text-[0.8125rem] text-muted-foreground">
          {meta.join(" · ")}
        </p>
      </div>
      {!session.current ? (
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0 text-muted-foreground"
          onClick={onSignOut}
        >
          {t("settings.signOut")}
        </Button>
      ) : null}
    </div>
  )
}

function SessionsGroup() {
  const t = useT()
  const queryClient = useQueryClient()
  const sessions = useQuery(sessionsQueryOptions())
  const [target, setTarget] = React.useState<SessionSummary | "others" | null>(
    null
  )

  const signOut = useMutation({
    mutationFn: async (which: SessionSummary | "others") =>
      which === "others"
        ? (await authApi.revokeOtherSessions()).revoked
        : (await authApi.revokeSession(which.id), 1),
    onSuccess: (count, which) => {
      void queryClient.invalidateQueries({ queryKey: sessionsQueryKey })
      toast.success(
        which === "others"
          ? t("settings.signedOutOthers", { count })
          : t("settings.signedOut")
      )
    },
    onError: () => toast.error(t("common.unknownError")),
  })

  const list = [...(sessions.data?.sessions ?? [])].sort(
    (a, b) => Number(b.current) - Number(a.current)
  )
  const others = list.filter((session) => !session.current)
  const targetLabel =
    target && target !== "others"
      ? (deviceLabel(parseUserAgent(target.userAgent)) ??
        t("settings.unknownDevice"))
      : ""

  return (
    <SettingsGroup
      title={t("settings.sessionsTitle")}
      description={t("settings.sessionsHint")}
      actions={
        others.length > 0 ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setTarget("others")}
          >
            {t("settings.signOutOthers")}
          </Button>
        ) : null
      }
    >
      {sessions.isPending ? (
        <Rows />
      ) : (
        <>
          {list.map((session) => (
            <SessionRow
              key={session.id}
              session={session}
              onSignOut={() => setTarget(session)}
            />
          ))}
          {others.length === 0 && sessions.isSuccess ? (
            <p className="px-5 py-4 text-[0.8125rem] text-muted-foreground">
              {t("settings.noOtherSessions")}
            </p>
          ) : null}
        </>
      )}
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
        title={
          target === "others"
            ? t("settings.signOutOthersTitle")
            : t("settings.signOutTitle", { device: targetLabel })
        }
        description={t(
          target === "others"
            ? "settings.signOutOthersDescription"
            : "settings.signOutDescription"
        )}
        confirmLabel={t(
          target === "others" ? "settings.signOutOthers" : "settings.signOut"
        )}
        onConfirm={async () => {
          if (target) await signOut.mutateAsync(target)
        }}
      />
    </SettingsGroup>
  )
}

export function SecuritySection() {
  const t = useT()
  return (
    <div>
      <SectionHeader
        title={t("settings.sectionSessions")}
        description={t("settings.securityIntro")}
      />
      <div className="space-y-8">
        <PasskeysGroup />
        <SessionsGroup />
        <SettingsGroup>
          <SettingsRow
            icon={<IconTile icon={KeyRoundIcon} tone="--kind-archive" />}
            label={t("settings.passwordTitle")}
            hint={t("settings.passwordHint")}
          />
        </SettingsGroup>
      </div>
    </div>
  )
}
