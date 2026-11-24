import { toast } from "sonner"

import { translate } from "@/lib/i18n/core"

/**
 * A deploy replaces every hashed asset, so a tab opened before it can no longer load lazy chunks
 * (the lightbox, a page, exifr…): the old files are gone. Those failures are not bugs to show as a
 * crash; the fix is to load the new build. Reloads are rate-limited (sessionStorage) so a broken
 * deploy cannot loop, and an upload in progress still gets the browser's "leave page?" prompt.
 */
const RELOAD_KEY = "davflare:stale-build-reload"
const MIN_RELOAD_INTERVAL_MS = 30_000

const PATTERNS = [
  /Failed to fetch dynamically imported module/i, // Chromium
  /error loading dynamically imported module/i, // Firefox
  /Importing a module script failed/i, // Safari
  /Unable to preload CSS/i, // Vite's preload helper
  /Expected a JavaScript[\w-]* module script/i,
  /is not a valid JavaScript MIME type/i,
]

let reloading = false
let notified = false
let reloadPage = () => window.location.reload()

export function isStaleBuildError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : String(error ?? "")
  return PATTERNS.some((pattern) => pattern.test(message))
}

/** Reload into the new build. False when it already did moments ago (then show the error instead). */
export function reloadIntoNewBuild(now = Date.now()): boolean {
  if (reloading) return true
  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_KEY) ?? 0)
    if (now - last < MIN_RELOAD_INTERVAL_MS) return false
    window.sessionStorage.setItem(RELOAD_KEY, String(now))
  } catch {
    // Storage blocked: the module flag still allows only one reload per page life.
  }
  reloading = true
  reloadPage()
  return true
}

/**
 * Background chunk failures (prefetches, best-effort helpers) only offer a reload: reloading on
 * its own in the middle of someone's work would be worse than a missing nicety. Failures that
 * would crash what the user asked for reload directly (`reloadIntoNewBuild` in the boundaries).
 */
export function installStaleBuildRecovery(): () => void {
  const onPreloadError = () => {
    window.setTimeout(() => {
      if (reloading || notified) return
      notified = true
      toast(translate("shell.newVersionTitle"), {
        description: translate("shell.newVersionBody"),
        duration: Infinity,
        action: {
          label: translate("shell.reload"),
          onClick: () => {
            reloading = true
            reloadPage()
          },
        },
      })
    }, 1500)
  }
  window.addEventListener("vite:preloadError", onPreloadError)
  return () => window.removeEventListener("vite:preloadError", onPreloadError)
}

/** Test helper: forget earlier reloads and replace the page reload. */
export function resetStaleBuild(
  reload: () => void = () => window.location.reload()
): void {
  reloading = false
  notified = false
  reloadPage = reload
}
