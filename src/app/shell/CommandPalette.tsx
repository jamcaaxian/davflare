import * as React from "react"

import { useIdlePrefetch } from "@/hooks/use-idle-prefetch"
import { useCommandPalette } from "@/lib/commands"

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.isContentEditable ||
    !!target.closest("input, textarea, select, [contenteditable='true']")
  )
}

/** ⌘K / Ctrl+K anywhere, "/" when not typing. No open/close animation: it is used constantly. */
function useGlobalShortcut() {
  const toggle = useCommandPalette((state) => state.toggle)
  const setOpen = useCommandPalette((state) => state.setOpen)
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        toggle()
      } else if (
        event.key === "/" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !isTypingTarget(event.target)
      ) {
        event.preventDefault()
        setOpen(true)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [toggle, setOpen])
}

const loadDialog = () => import("./CommandPaletteDialog")
const CommandPaletteDialog = React.lazy(loadDialog)

/**
 * The ⌘K palette: the shortcut is always live, the dialog (and cmdk) is a separate chunk fetched
 * when the app is idle and mounted from the first open on.
 */
export function CommandPalette() {
  const open = useCommandPalette((state) => state.open)
  const [mounted, setMounted] = React.useState(open)
  if (open && !mounted) setMounted(true)
  useGlobalShortcut()
  useIdlePrefetch(loadDialog)
  if (!mounted) return null
  return (
    <React.Suspense fallback={null}>
      <CommandPaletteDialog />
    </React.Suspense>
  )
}
