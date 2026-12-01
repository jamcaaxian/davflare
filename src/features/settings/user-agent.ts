/**
 * Just enough User-Agent parsing to label sessions ("Safari · iPhone") and name new passkeys.
 * Order matters: Edge and Opera contain "Chrome", Chrome contains "Safari".
 */
export type DeviceKind = "phone" | "tablet" | "desktop" | "unknown"

export interface DeviceInfo {
  browser: string | null
  os: string | null
  kind: DeviceKind
}

const BROWSERS: ReadonlyArray<[RegExp, string]> = [
  [/EdgiOS|EdgA|Edg\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/SamsungBrowser/, "Samsung Internet"],
  [/FxiOS|Firefox\//, "Firefox"],
  [/CriOS|Chrome\//, "Chrome"],
  [/Version\/[\d.]+.*Safari\//, "Safari"],
]

const SYSTEMS: ReadonlyArray<[RegExp, string, DeviceKind]> = [
  [/iPhone|iPod/, "iPhone", "phone"],
  [/iPad/, "iPad", "tablet"],
  [/Android(?=.*Mobile)/, "Android", "phone"],
  [/Android/, "Android", "tablet"],
  [/CrOS/, "ChromeOS", "desktop"],
  [/Windows NT/, "Windows", "desktop"],
  [/Mac OS X|Macintosh/, "macOS", "desktop"],
  [/Linux/, "Linux", "desktop"],
]

export function parseUserAgent(
  userAgent: string | null | undefined
): DeviceInfo {
  if (!userAgent) return { browser: null, os: null, kind: "unknown" }
  const browser =
    BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1] ?? null
  const system = SYSTEMS.find(([pattern]) => pattern.test(userAgent))
  return { browser, os: system?.[1] ?? null, kind: system?.[2] ?? "unknown" }
}

/** "Chrome · macOS", "Safari · iPhone", or null when nothing is recognisable. */
export function deviceLabel(info: DeviceInfo): string | null {
  const parts = [info.browser, info.os].filter(Boolean)
  return parts.length > 0 ? parts.join(" · ") : null
}
