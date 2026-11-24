import { toast } from "sonner"

import { translate } from "@/lib/i18n"

/** Copy text and confirm with a toast; falls back to a hidden textarea where the API is missing. */
export async function copyText(
  text: string,
  message: string = translate("common.copied")
): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
    } else {
      const area = document.createElement("textarea")
      area.value = text
      area.setAttribute("readonly", "")
      area.style.position = "fixed"
      area.style.opacity = "0"
      document.body.appendChild(area)
      area.select()
      const ok = document.execCommand("copy")
      area.remove()
      if (!ok) throw new Error("copy failed")
    }
    toast.success(message)
    return true
  } catch {
    toast.error(translate("common.unknownError"))
    return false
  }
}
