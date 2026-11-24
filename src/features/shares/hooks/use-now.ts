import * as React from "react"

/** The current time, refreshed every `interval` ms (countdowns that must not go stale). */
export function useNow(interval = 30_000): number {
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), interval)
    return () => window.clearInterval(id)
  }, [interval])
  return now
}
