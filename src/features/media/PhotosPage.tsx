import { ImagesIcon } from "lucide-react"

import { PlaceholderPage } from "@/components/page"
import { useT } from "@/lib/i18n"

// TODO(wave2:media): the Photos timeline (justified, virtualised, grouped by date taken).
export function PhotosPage() {
  const t = useT()
  return (
    <PlaceholderPage
      title={t("media.photosTitle")}
      description={t("media.photosDescription")}
      icon={ImagesIcon}
    />
  )
}
