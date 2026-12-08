import * as React from "react"

type IdleWindow = {
  requestIdleCallback?: (
    cb: () => void,
    options?: { timeout: number }
  ) => number
  cancelIdleCallback?: (id: number) => void
}

/**
 * Fetch a lazy chunk once the app is idle, so its first use is instant. A failed prefetch is
 * reported by Vite (`vite:preloadError`); the real use handles the error.
 */
export function useIdlePrefetch(load: () => Promise<unknown>): void {
  React.useEffect(() => {
    const { requestIdleCallback: idle, cancelIdleCallback: cancel } =
      globalThis as IdleWindow
    const prefetch = () => void load().catch(() => undefined)
    const handle = idle
      ? idle(prefetch, { timeout: 2500 })
      : window.setTimeout(prefetch, 2000)
    return () => {
      if (idle && cancel) cancel(handle)
      else window.clearTimeout(handle)
    }
  }, [load])
}
