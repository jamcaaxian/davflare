import { Trash2Icon } from "lucide-react"

import { PlaceholderPage } from "@/components/page"
import { useT } from "@/lib/i18n"

export function TrashPage() {
  const t = useT()
  return <PlaceholderPage title={t("trash.title")} description={t("trash.description")} icon={Trash2Icon} />
}
