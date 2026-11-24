import * as React from "react"
import { Trash2Icon } from "lucide-react"
import { toast } from "sonner"
import type { SiteSummary } from "@shared/api"

import { ConfirmDialog } from "@/components/confirm-dialog"
import { Checkbox } from "@/components/ui/checkbox"
import { isApiError } from "@/lib/api"
import { useT } from "@/lib/i18n"

import { useDeleteSite } from "../api"

/** Deleting a site removes its files for good (it skips the trash); the config can stay for a redeploy. */
export function DeleteSiteDialog({
  site,
  onClose,
}: {
  site: SiteSummary | null
  onClose: () => void
}) {
  const t = useT()
  const remove = useDeleteSite()
  const [purge, setPurge] = React.useState(true)
  const hasConfig = Boolean(
    site && (site.spa || site.passwordProtected || site.hostname)
  )

  return (
    <ConfirmDialog
      open={site !== null}
      onOpenChange={(next) => {
        if (next) return
        onClose()
        setPurge(true)
      }}
      icon={<Trash2Icon />}
      title={t("sites.deleteTitle", { slug: site?.slug ?? "" })}
      description={
        <>
          <span className="block">{t("sites.deleteBody")}</span>
          <span className="mt-4 flex items-start gap-2.5 text-left text-foreground">
            <Checkbox
              id="delete-purge"
              checked={purge}
              onCheckedChange={(value) => setPurge(value === true)}
              className="mt-0.5"
            />
            <label
              htmlFor="delete-purge"
              className="grid gap-0.5 text-sm font-medium"
            >
              {t("sites.deletePurge")}
              <span className="text-[0.8125rem] font-normal text-muted-foreground">
                {hasConfig
                  ? t("sites.deletePurgeHintConfig")
                  : t("sites.deletePurgeHint")}
              </span>
            </label>
          </span>
        </>
      }
      confirmLabel={t("sites.delete")}
      onConfirm={async () => {
        if (!site) return
        try {
          const result = await remove.mutateAsync({ slug: site.slug, purge })
          toast.success(
            t("sites.deleted", { slug: site.slug, count: result.deleted })
          )
        } catch (error) {
          toast.error(
            isApiError(error) ? error.message : t("common.unknownError")
          )
          throw error
        }
      }}
    />
  )
}
