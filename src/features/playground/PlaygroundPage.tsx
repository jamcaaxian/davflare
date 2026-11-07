import { TerminalSquareIcon } from "lucide-react"

import { PlaceholderPage } from "@/components/page"
import { useT } from "@/lib/i18n"

export function PlaygroundPage() {
  const t = useT()
  return <PlaceholderPage title={t("playground.title")} description={t("playground.description")} icon={TerminalSquareIcon} />
}
