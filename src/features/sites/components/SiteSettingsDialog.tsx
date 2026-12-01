import * as React from "react"
import {
  GlobeLockIcon,
  LockKeyholeIcon,
  RouteIcon,
  SlidersHorizontalIcon,
  XIcon,
} from "lucide-react"
import { toast } from "sonner"
import type { SiteConfigRequest, SiteSummary } from "@shared/api"
import { SITE_PASSWORD_MAX_LEN } from "@shared/sites/rules"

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
import { Switch } from "@/components/ui/switch"
import { isApiError } from "@/lib/api"
import { appOrigin } from "@/lib/paths"
import { useT } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { useUpdateSiteConfig } from "../api"
import { hostnameProblem, normalizeHostname } from "../lib/urls"

export interface SiteSettingsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  site: SiteSummary
  sitesHost: string | null
}

/** What changed between the stored config and the form; absent fields stay as they are. */
export function configPatch(
  site: Pick<SiteSummary, "slug" | "spa" | "hostname">,
  form: {
    spa: boolean
    password: string
    clearPassword: boolean
    hostname: string
  }
): SiteConfigRequest | null {
  const patch: SiteConfigRequest = { slug: site.slug }
  let changed = false
  if (form.spa !== site.spa) {
    patch.spa = form.spa
    changed = true
  }
  if (form.clearPassword) {
    patch.password = null
    changed = true
  } else if (form.password.trim()) {
    patch.password = form.password
    changed = true
  }
  const hostname = normalizeHostname(form.hostname)
  if (hostname !== (site.hostname ?? "")) {
    patch.hostname = hostname || null
    changed = true
  }
  return changed ? patch : null
}

export function SiteSettingsDialog({
  open,
  onOpenChange,
  site,
  sitesHost,
}: SiteSettingsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100svh-2rem)] grid-cols-[minmax(0,1fr)] gap-5 overflow-y-auto sm:max-w-lg">
        <SettingsBody
          site={site}
          sitesHost={sitesHost}
          onOpenChange={onOpenChange}
        />
      </DialogContent>
    </Dialog>
  )
}

function Section({
  icon: Icon,
  title,
  hint,
  control,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>
  title: string
  hint?: string
  control?: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <section className="rounded-3xl bg-surface-sunken p-4">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-background text-muted-foreground shadow-card">
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1 space-y-0.5">
          <h3 className="text-sm font-medium">{title}</h3>
          {hint ? (
            <p className="text-[0.8125rem] text-pretty text-muted-foreground">
              {hint}
            </p>
          ) : null}
        </div>
        {control}
      </div>
      {children ? (
        <div className="mt-3.5 grid gap-3 sm:pl-11">{children}</div>
      ) : null}
    </section>
  )
}

function SettingsBody({
  site,
  sitesHost,
  onOpenChange,
}: Pick<SiteSettingsDialogProps, "site" | "sitesHost" | "onOpenChange">) {
  const t = useT()
  const update = useUpdateSiteConfig()
  const [spa, setSpa] = React.useState(site.spa)
  const [password, setPassword] = React.useState("")
  const [clearPassword, setClearPassword] = React.useState(false)
  const [hostname, setHostname] = React.useState(site.hostname ?? "")

  const problem = hostnameProblem(hostname, sitesHost)
  const patch = configPatch(site, { spa, password, clearPassword, hostname })
  const canSave = patch !== null && !problem && !update.isPending
  const appHost =
    typeof window === "undefined" ? "" : new URL(appOrigin()).hostname

  async function save() {
    if (!patch || problem) return
    try {
      await update.mutateAsync(patch)
      toast.success(t("sites.settingsSaved"))
      onOpenChange(false)
    } catch (error) {
      toast.error(isApiError(error) ? error.message : t("common.unknownError"))
    }
  }

  return (
    <>
      <DialogHeader className="flex-row items-center gap-3.5">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-brand-strong">
          <SlidersHorizontalIcon className="size-5" />
        </span>
        <div className="min-w-0 space-y-0.5 pr-6">
          <DialogTitle className="leading-snug text-balance break-words">
            {t("sites.settingsTitle", { slug: site.slug })}
          </DialogTitle>
          <DialogDescription>
            {t("sites.settingsDescription")}
          </DialogDescription>
        </div>
      </DialogHeader>

      <form
        className="grid gap-3"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <Section
          icon={RouteIcon}
          title={t("sites.spaTitle")}
          hint={t("sites.spaHint")}
          control={
            <Switch
              aria-label={t("sites.spaTitle")}
              checked={spa}
              onCheckedChange={setSpa}
            />
          }
        />

        <Section
          icon={LockKeyholeIcon}
          title={t("sites.passwordTitle")}
          hint={
            site.passwordProtected
              ? t("sites.passwordOn")
              : t("sites.passwordOff")
          }
        >
          <Field>
            <FieldLabel htmlFor="site-password" className="sr-only">
              {t("sites.passwordLabel")}
            </FieldLabel>
            <div className="flex gap-2">
              <Input
                id="site-password"
                type="password"
                autoComplete="new-password"
                value={clearPassword ? "" : password}
                disabled={clearPassword}
                maxLength={SITE_PASSWORD_MAX_LEN}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={
                  clearPassword
                    ? t("sites.passwordWillClear")
                    : site.passwordProtected
                      ? t("sites.passwordReplace")
                      : t("sites.passwordSet")
                }
              />
              {site.passwordProtected ? (
                <Button
                  type="button"
                  variant={clearPassword ? "secondary" : "outline"}
                  onClick={() => {
                    setClearPassword((value) => !value)
                    setPassword("")
                  }}
                >
                  {clearPassword
                    ? t("sites.passwordKeep")
                    : t("sites.passwordRemove")}
                </Button>
              ) : null}
            </div>
            <FieldDescription>{t("sites.passwordHint")}</FieldDescription>
          </Field>
        </Section>

        <Section
          icon={GlobeLockIcon}
          title={t("sites.domainTitle")}
          hint={t("sites.domainHint")}
        >
          <Field data-invalid={problem ? true : undefined}>
            <FieldLabel htmlFor="site-hostname" className="sr-only">
              {t("sites.domainLabel")}
            </FieldLabel>
            <div className="flex gap-2">
              <Input
                id="site-hostname"
                value={hostname}
                onChange={(event) => setHostname(event.target.value)}
                placeholder={t("sites.domainPlaceholder")}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={problem ? true : undefined}
                className="numeric"
              />
              {hostname ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("sites.domainClear")}
                  onClick={() => setHostname("")}
                >
                  <XIcon />
                </Button>
              ) : null}
            </div>
            {problem ? (
              <FieldError>
                {problem === "invalid"
                  ? t("sites.domainInvalid")
                  : t("sites.domainSameAsHost")}
              </FieldError>
            ) : null}
          </Field>
          <ol
            className={cn("grid gap-2 text-[0.8125rem] text-muted-foreground")}
          >
            {(["domainStep1", "domainStep2", "domainStep3"] as const).map(
              (key, index) => (
                <li key={key} className="flex gap-2.5">
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-background numeric text-[0.6875rem] font-semibold text-foreground shadow-card">
                    {index + 1}
                  </span>
                  <span className="text-pretty">
                    {t(`sites.${key}`, { host: appHost || t("sites.thisApp") })}
                  </span>
                </li>
              )
            )}
          </ol>
          <p className="text-xs text-muted-foreground">
            {t("sites.domainCert")}
          </p>
        </Section>

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
          >
            {t("common.cancel")}
          </Button>
          <Button type="submit" disabled={!canSave}>
            {update.isPending ? <Spinner data-icon="inline-start" /> : null}
            {t("common.save")}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
