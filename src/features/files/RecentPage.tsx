import { ClockIcon } from "lucide-react"

import { PlaceholderPage } from "@/components/page"
import { useT } from "@/lib/i18n"

// TODO(wave2:files): recently opened/uploaded files (local history + upload log), with thumbnails.
export function RecentPage() {
  const t = useT()
  return <PlaceholderPage title={t("files.recentTitle")} description={t("files.recentDescription")} icon={ClockIcon} />
}
