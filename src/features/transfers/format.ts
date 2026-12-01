import { formatBytes } from "@/lib/format"
import { intlLocale, type Locale, type Translate } from "@/lib/i18n"

import type { TransferErrorInfo } from "./engine/types"

/** "8 秒" / "3 min" / "1 hr 5 min" — short, rounded up so a countdown never shows 0 too early. */
export function formatDuration(seconds: number, locale: Locale): string {
  const tag = intlLocale(locale)
  const unit = (value: number, name: "second" | "minute" | "hour") =>
    new Intl.NumberFormat(tag, {
      style: "unit",
      unit: name,
      unitDisplay: "short",
    }).format(value)
  if (seconds < 60) return unit(Math.max(1, Math.ceil(seconds)), "second")
  if (seconds < 3600) return unit(Math.ceil(seconds / 60), "minute")
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.ceil((seconds % 3600) / 60)
  return minutes > 0 && minutes < 60
    ? `${unit(hours, "hour")} ${unit(minutes, "minute")}`
    : unit(Math.round(seconds / 3600), "hour")
}

export function formatSpeed(
  bytesPerSecond: number,
  locale: Locale,
  t: Translate
): string {
  return t("transfers.speed", { speed: formatBytes(bytesPerSecond, locale) })
}

/** A short, human reason for a failed transfer (server messages are kept when they are specific). */
export function transferErrorMessage(
  error: TransferErrorInfo | undefined,
  t: Translate
): string {
  if (!error) return t("transfers.errorUnknown")
  const status = error.status ?? -1
  if (status === 0 || error.code === "network" || error.code === "timeout")
    return t("transfers.errorNetwork")
  if (status === 413 || error.code === "payload_too_large")
    return t("transfers.errorTooLarge")
  if (
    status === 403 ||
    error.code === "forbidden" ||
    error.code === "read_only"
  )
    return t("transfers.errorForbidden")
  if (status === 409)
    return error.message && !/^HTTP \d+$/.test(error.message)
      ? error.message
      : t("transfers.errorConflict")
  if (status >= 500) return t("transfers.errorServer")
  return error.message && !/^HTTP \d+$/.test(error.message)
    ? error.message
    : t("transfers.errorUnknown")
}
