import { ListChecksIcon } from "lucide-react"

import { PlaceholderPage } from "@/components/page"
import { useT } from "@/lib/i18n"

// TODO(wave2:settings): run GET /api/setup and render each check with status + fix-it hints.
export function SetupPage() {
  const t = useT()
  return (
    <PlaceholderPage
      title={t("settings.setupTitle")}
      description={t("settings.setupDescription")}
      icon={ListChecksIcon}
    />
  )
}
