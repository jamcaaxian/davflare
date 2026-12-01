import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import {
  BotIcon,
  KeyRoundIcon,
  MonitorSmartphoneIcon,
  PlusIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { toast } from "sonner"
import type { TokenScope, TokenSummary } from "@shared/api"

import { ConfirmDialog } from "@/components/confirm-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { tokensApi } from "@/lib/api"
import { useFeatureFlags } from "@/lib/config"
import { formatDate, formatRelativeTime } from "@/lib/format"
import { useLocale, useT, type MessageKey } from "@/lib/i18n"

import { tokensQueryKey, tokensQueryOptions } from "../api"
import { tokenWizard } from "../index"
import {
  Callout,
  IconTile,
  SectionHeader,
  SettingsGroup,
} from "./SettingsLayout"

const SCOPE_LABEL: Record<TokenScope, MessageKey> = {
  api: "settings.scopeApi",
  mcp: "settings.scopeMcp",
  webdav: "settings.scopeWebdav",
}

function tokenTone(
  token: TokenSummary
): [React.ComponentType<{ className?: string }>, string] {
  if (token.kind === "device") return [MonitorSmartphoneIcon, "--kind-folder"]
  if (token.scopes.length === 1 && token.scopes[0] === "mcp")
    return [BotIcon, "--kind-code"]
  return [KeyRoundIcon, "--kind-archive"]
}

export function isExpired(token: TokenSummary, now = Date.now()): boolean {
  return token.expiresAt !== null && Date.parse(token.expiresAt) <= now
}

function TokenRow({
  token,
  onRevoke,
}: {
  token: TokenSummary
  onRevoke: () => void
}) {
  const t = useT()
  const locale = useLocale()
  const [icon, tone] = tokenTone(token)
  const expired = isExpired(token)
  const meta = [
    `${token.prefix}…`,
    t("settings.createdAgo", {
      time: formatRelativeTime(token.createdAt, locale),
    }),
    token.lastUsedAt
      ? t("settings.lastUsedAgo", {
          time: formatRelativeTime(token.lastUsedAt, locale),
        })
      : t("settings.neverUsed"),
  ]
  if (token.expiresAt && !expired)
    meta.push(
      t("settings.expiresOn", { date: formatDate(token.expiresAt, locale) })
    )

  return (
    <div
      className="flex items-center gap-3.5 px-5 py-4"
      data-expired={expired || undefined}
    >
      <IconTile
        icon={icon}
        tone={tone}
        className={expired ? "opacity-50 grayscale" : undefined}
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="truncate font-medium">{token.name}</span>
          {expired ? (
            <Badge variant="destructive">{t("settings.expired")}</Badge>
          ) : null}
          {token.scopes.map((scope) => (
            <Badge key={scope} variant="secondary">
              {t(SCOPE_LABEL[scope])}
            </Badge>
          ))}
          {token.readOnly ? (
            <Badge variant="outline">{t("settings.readOnly")}</Badge>
          ) : null}
          {token.root ? (
            <Badge variant="outline" className="max-w-48 truncate font-mono">
              {t("settings.rootBadge", { root: token.root })}
            </Badge>
          ) : null}
        </div>
        <p className="mt-1 truncate numeric text-[0.8125rem] text-muted-foreground">
          {meta.join(" · ")}
        </p>
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
        onClick={onRevoke}
      >
        {t("settings.revoke")}
      </Button>
    </div>
  )
}

function RowsSkeleton() {
  return (
    <>
      {Array.from({ length: 2 }, (_, index) => (
        <div key={index} className="flex items-center gap-3.5 px-5 py-4">
          <Skeleton className="size-9 rounded-xl" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-40 rounded-full" />
            <Skeleton className="h-3 w-64 max-w-full rounded-full" />
          </div>
        </div>
      ))}
    </>
  )
}

function EmptyRow({ children }: { children: React.ReactNode }) {
  return (
    <p className="px-5 py-6 text-sm text-pretty text-muted-foreground">
      {children}
    </p>
  )
}

export function AccessSection() {
  const t = useT()
  const queryClient = useQueryClient()
  const flags = useFeatureFlags()
  const tokens = useQuery(tokensQueryOptions())
  const [revoking, setRevoking] = React.useState<TokenSummary | null>(null)

  const revoke = useMutation({
    mutationFn: (token: TokenSummary) => tokensApi.revoke(token.id),
    onSuccess: (_result, token) => {
      queryClient.setQueryData<TokenSummary[]>(tokensQueryKey, (list) =>
        list?.filter((item) => item.id !== token.id)
      )
      toast.success(t("settings.revoked", { name: token.name }))
    },
    onError: () => toast.error(t("common.unknownError")),
  })

  const all = tokens.data ?? []
  const apiTokens = all.filter((token) => token.kind !== "device")
  const deviceTokens = all.filter((token) => token.kind === "device")

  function group(list: TokenSummary[], empty: MessageKey) {
    if (tokens.isPending) return <RowsSkeleton />
    if (tokens.isError) return <EmptyRow>{t("common.unknownError")}</EmptyRow>
    if (list.length === 0) return <EmptyRow>{t(empty)}</EmptyRow>
    return list.map((token) => (
      <TokenRow
        key={token.id}
        token={token}
        onRevoke={() => setRevoking(token)}
      />
    ))
  }

  return (
    <div>
      <SectionHeader
        title={t("settings.sectionAccess")}
        description={t("settings.accessIntro")}
        actions={
          <Button onClick={() => tokenWizard.open({})}>
            <PlusIcon data-icon="inline-start" />
            {t("settings.newToken")}
          </Button>
        }
      />

      <div className="space-y-8">
        {!flags.apiKey ? (
          <Callout
            tone="warning"
            icon={TriangleAlertIcon}
            action={
              <Button
                variant="outline"
                size="sm"
                render={
                  <Link
                    to="/settings/{-$section}"
                    params={{ section: "features" }}
                  />
                }
              >
                {t("settings.openFeatures")}
              </Button>
            }
          >
            {t("settings.apiKeyOffBanner")}
          </Callout>
        ) : null}

        <SettingsGroup
          title={t("settings.apiTokensTitle")}
          description={t("settings.apiTokensHint")}
        >
          {group(apiTokens, "settings.noApiTokens")}
        </SettingsGroup>

        <SettingsGroup
          title={t("settings.deviceTokensTitle")}
          description={t("settings.deviceTokensHint")}
          actions={
            <Button
              variant="outline"
              size="sm"
              onClick={() => tokenWizard.open({ purpose: "device" })}
            >
              <PlusIcon data-icon="inline-start" />
              {t("settings.purposeDevice")}
            </Button>
          }
        >
          {group(deviceTokens, "settings.noDeviceTokens")}
        </SettingsGroup>
      </div>

      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(open) => !open && setRevoking(null)}
        title={
          revoking ? t("settings.revokeTitle", { name: revoking.name }) : ""
        }
        description={t("settings.revokeDescription")}
        confirmLabel={t("settings.revoke")}
        onConfirm={async () => {
          if (revoking) await revoke.mutateAsync(revoking)
        }}
      />
    </div>
  )
}
