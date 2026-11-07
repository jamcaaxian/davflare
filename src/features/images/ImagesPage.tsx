import { ImageUpIcon } from "lucide-react"

import { PlaceholderPage } from "@/components/page"
import { useT } from "@/lib/i18n"

export function ImagesPage() {
  const t = useT()
  return <PlaceholderPage title={t("images.title")} description={t("images.description")} icon={ImageUpIcon} />
}
