import { InboxIcon } from "lucide-react"

import { PlaceholderPage } from "@/components/page"
import { useT } from "@/lib/i18n"

// TODO(wave2:shares): list collect links (/api/collects) with usage, expiry, disable/delete.
export function RequestsPage() {
  const t = useT()
  return <PlaceholderPage title={t("requests.title")} description={t("requests.description")} icon={InboxIcon} />
}
