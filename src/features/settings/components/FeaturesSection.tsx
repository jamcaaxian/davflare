import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  BotIcon,
  GlobeIcon,
  HardDriveIcon,
  ImageIcon,
  InfoIcon,
  KeyRoundIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { toast } from "sonner"
import type { ConfigResponse, FeatureFlagName } from "@shared/api"

import { ConfirmDialog } from "@/components/confirm-dialog"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { configApi } from "@/lib/api"
import { configQueryKey, configQueryOptions } from "@/lib/config"
import { useT, type MessageKey } from "@/lib/i18n"

import {
  Callout,
  IconTile,
  SectionHeader,
  SettingsGroup,
  SettingsRow,
} from "./SettingsLayout"

interface FlagMeta {
  label: MessageKey
  hint: MessageKey
  consequence: MessageKey
  icon: React.ComponentType<{ className?: string }>
  tone: string
}

const FLAGS: ReadonlyArray<[FeatureFlagName, FlagMeta]> = [
  [
    "webdav",
    {
      label: "settings.flagWebdav",
      hint: "settings.flagWebdavHint",
      consequence: "settings.disableWebdav",
      icon: HardDriveIcon,
      tone: "--kind-folder",
    },
  ],
  [
    "apiKey",
    {
      label: "settings.flagApiKey",
      hint: "settings.flagApiKeyHint",
      consequence: "settings.disableApiKey",
      icon: KeyRoundIcon,
      tone: "--kind-archive",
    },
  ],
  [
    "mcp",
    {
      label: "settings.flagMcp",
      hint: "settings.flagMcpHint",
      consequence: "settings.disableMcp",
      icon: BotIcon,
      tone: "--kind-code",
    },
  ],
  [
    "sites",
    {
      label: "settings.flagSites",
      hint: "settings.flagSitesHint",
      consequence: "settings.disableSites",
      icon: GlobeIcon,
      tone: "--kind-image",
    },
  ],
  [
    "imageHost",
    {
      label: "settings.flagImageHost",
      hint: "settings.flagImageHostHint",
      consequence: "settings.disableImageHost",
      icon: ImageIcon,
      tone: "--kind-audio",
    },
  ],
]

export function FeaturesSection() {
  const t = useT()
  const queryClient = useQueryClient()
  const config = useQuery(configQueryOptions())
  const [confirming, setConfirming] = React.useState<FeatureFlagName | null>(
    null
  )

  const save = useMutation({
    mutationFn: ({ name, value }: { name: FeatureFlagName; value: boolean }) =>
      configApi.patch({ [name]: value }),
    onMutate: async ({ name, value }) => {
      await queryClient.cancelQueries({ queryKey: configQueryKey })
      const previous = queryClient.getQueryData<ConfigResponse>(configQueryKey)
      if (previous)
        queryClient.setQueryData<ConfigResponse>(configQueryKey, {
          ...previous,
          [name]: value,
        })
      return { previous }
    },
    onError: (_error, _vars, context) => {
      if (context?.previous)
        queryClient.setQueryData(configQueryKey, context.previous)
      toast.error(t("settings.flagFailed"))
    },
    onSuccess: (next, { name, value }) => {
      queryClient.setQueryData(configQueryKey, next)
      const label = t(FLAGS.find(([flag]) => flag === name)![1].label)
      toast.success(
        t(value ? "settings.flagOn" : "settings.flagOff", { name: label })
      )
    },
  })

  const data = config.data
  const pendingMeta = confirming
    ? FLAGS.find(([flag]) => flag === confirming)![1]
    : null

  return (
    <div>
      <SectionHeader
        title={t("settings.sectionFeatures")}
        description={t("settings.featuresIntro")}
      />

      <div className="space-y-8">
        <div className="space-y-3">
          {data?.mcp && !data.apiKey ? (
            <Callout tone="warning" icon={TriangleAlertIcon}>
              {t("settings.mcpBlocked")}
            </Callout>
          ) : null}
          {data && (data.sites || data.imageHost) && !data.sitesHost ? (
            <Callout icon={InfoIcon}>{t("settings.sitesHostMissing")}</Callout>
          ) : null}

          <SettingsGroup>
            {FLAGS.map(([name, meta]) => {
              const needs =
                name === "mcp"
                  ? t("settings.needsApiKey")
                  : name === "sites" || name === "imageHost"
                    ? t("settings.needsSitesHost")
                    : null
              const unmet =
                (name === "mcp" && data && !data.apiKey) ||
                ((name === "sites" || name === "imageHost") &&
                  data &&
                  !data.sitesHost)
              return (
                <SettingsRow
                  key={name}
                  icon={<IconTile icon={meta.icon} tone={meta.tone} />}
                  label={
                    <span className="flex flex-wrap items-center gap-2">
                      {t(meta.label)}
                      {needs ? (
                        <Badge
                          variant={unmet ? "outline" : "secondary"}
                          className={
                            unmet ? "border-warning/40 text-warning" : undefined
                          }
                        >
                          {needs}
                        </Badge>
                      ) : null}
                    </span>
                  }
                  hint={t(meta.hint)}
                  control={
                    data ? (
                      <Switch
                        aria-label={t(meta.label)}
                        checked={data[name]}
                        disabled={
                          save.isPending && save.variables?.name === name
                        }
                        onCheckedChange={(checked) => {
                          if (checked) save.mutate({ name, value: true })
                          else setConfirming(name)
                        }}
                      />
                    ) : (
                      <Skeleton className="h-5 w-11 rounded-full" />
                    )
                  }
                />
              )
            })}
          </SettingsGroup>
        </div>

        <SettingsGroup
          title={t("settings.deployFacts")}
          description={t("settings.deployFactsHint")}
        >
          <SettingsRow
            label={t("settings.publicRead")}
            hint={t("settings.publicReadHint")}
            control={
              data ? (
                <Badge
                  variant={data.publicRead ? "outline" : "secondary"}
                  className={
                    data.publicRead
                      ? "border-warning/40 text-warning"
                      : undefined
                  }
                >
                  {t(data.publicRead ? "settings.on" : "settings.off")}
                </Badge>
              ) : (
                <Skeleton className="h-5 w-10 rounded-full" />
              )
            }
          />
          <SettingsRow
            label={t("settings.sitesHost")}
            hint={t("settings.sitesHostHint")}
            control={
              data ? (
                data.sitesHost ? (
                  <code className="rounded-full bg-muted px-2.5 py-1 font-mono text-xs">
                    {data.sitesHost}
                  </code>
                ) : (
                  <Badge variant="secondary">{t("settings.notSet")}</Badge>
                )
              ) : (
                <Skeleton className="h-5 w-24 rounded-full" />
              )
            }
          />
        </SettingsGroup>
      </div>

      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(open) => !open && setConfirming(null)}
        title={
          pendingMeta
            ? t("settings.disableTitle", { name: t(pendingMeta.label) })
            : ""
        }
        description={pendingMeta ? t(pendingMeta.consequence) : ""}
        confirmLabel={t("settings.turnOff")}
        onConfirm={async () => {
          if (confirming)
            await save.mutateAsync({ name: confirming, value: false })
        }}
      />
    </div>
  )
}
