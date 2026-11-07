import { GlobeIcon } from "lucide-react"

import { PlaceholderPage } from "@/components/page"
import { useT } from "@/lib/i18n"

export function SitesPage() {
  const t = useT()
  return <PlaceholderPage title={t("sites.title")} description={t("sites.description")} icon={GlobeIcon} />
}
