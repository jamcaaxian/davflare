import { Link2Icon } from "lucide-react"

import { PlaceholderPage } from "@/components/page"
import { useT } from "@/lib/i18n"

// TODO(wave2:shares): list shares (/api/shares) with status, expiry countdown, QR and revoke.
export function SharesPage() {
  const t = useT()
  return <PlaceholderPage title={t("shares.title")} description={t("shares.description")} icon={Link2Icon} />
}
