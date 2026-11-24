import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import {
  EyeIcon,
  InfoIcon,
  KeySquareIcon,
  PlusIcon,
  TriangleAlertIcon,
} from "lucide-react"

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import { configQueryOptions } from "@/lib/config"
import { appOrigin } from "@/lib/paths"
import { useT } from "@/lib/i18n"

import { tokenWizard } from "../index"
import { useLocalized, WEBDAV_CLIENTS } from "../content"
import { webdavEndpoint } from "../integrations"
import { CodeBlock, CopyField } from "./copy"
import { Callout, SectionHeader, SettingsGroup } from "./SettingsLayout"

export function WebdavSection() {
  const t = useT()
  const localize = useLocalized()
  const config = useQuery(configQueryOptions())
  const url = webdavEndpoint(appOrigin())
  const username = config.data?.username ?? ""
  const vars = { url, username: username || "admin" }

  return (
    <div>
      <SectionHeader
        title={t("settings.sectionWebdav")}
        description={t("settings.webdavIntro")}
      />

      <div className="space-y-8">
        {config.data && !config.data.webdav ? (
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
            {t("settings.webdavOff")}
          </Callout>
        ) : null}
        {config.data?.publicRead ? (
          <Callout tone="warning" icon={EyeIcon}>
            {t("settings.publicReadOn")}
          </Callout>
        ) : null}

        <SettingsGroup title={t("settings.connection")}>
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <CopyField
              className="sm:col-span-2"
              label={t("settings.address")}
              value={url}
            />
            <CopyField label={t("settings.username")} value={username || "—"} />
            <div className="space-y-1.5">
              <div className="px-1 text-xs font-medium text-muted-foreground">
                {t("settings.password")}
              </div>
              <div className="flex min-h-10 items-center gap-2 rounded-2xl bg-surface-sunken px-3.5 py-2 text-sm text-muted-foreground ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.08]">
                <KeySquareIcon className="size-4 shrink-0" />
                {t("settings.ownerPasswordNote")}
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
            <p className="text-[0.8125rem] text-pretty text-muted-foreground">
              {t("settings.devicePasswordHint")}
            </p>
            <Button
              className="shrink-0"
              onClick={() => tokenWizard.open({ purpose: "device" })}
            >
              <PlusIcon data-icon="inline-start" />
              {t("settings.createDevicePassword")}
            </Button>
          </div>
        </SettingsGroup>

        <Callout icon={InfoIcon}>{t("settings.sizeLimit")}</Callout>

        <section className="space-y-3">
          <header className="space-y-1 px-1">
            <h2 className="text-[0.9375rem] font-semibold tracking-tight">
              {t("settings.clientsTitle")}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t("settings.clientsHint")}
            </p>
          </header>
          <Accordion className="rounded-3xl border-0 bg-card shadow-card ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.07]">
            {WEBDAV_CLIENTS.map((client) => (
              <AccordionItem
                key={client.id}
                value={client.id}
                className="border-border/70 data-open:bg-transparent"
              >
                <AccordionTrigger className="px-5 py-4 text-[0.9375rem] hover:no-underline">
                  {localize(client.name)}
                </AccordionTrigger>
                <AccordionContent className="px-5">
                  <ol className="space-y-2.5">
                    {client.steps.map((step, index) => (
                      <li
                        key={index}
                        className="flex gap-3 text-sm text-pretty"
                      >
                        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted numeric text-[0.6875rem] font-semibold text-muted-foreground">
                          {index + 1}
                        </span>
                        <span className="min-w-0 pt-px">
                          {localize(step, vars)}
                        </span>
                      </li>
                    ))}
                  </ol>
                  {client.code ? (
                    <CodeBlock
                      className="mt-4"
                      code={client.code(vars)}
                      label={localize(client.name)}
                    />
                  ) : null}
                  {client.note ? (
                    <p className="mt-3 text-xs text-pretty text-muted-foreground">
                      {localize(client.note)}
                    </p>
                  ) : null}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </section>
      </div>
    </div>
  )
}
