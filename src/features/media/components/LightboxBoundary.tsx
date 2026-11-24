import * as React from "react"
import { toast } from "sonner"

import { translate } from "@/lib/i18n/core"
import { isStaleBuildError, reloadIntoNewBuild } from "@/lib/stale-build"

/**
 * Keeps a failing viewer from taking the page down. A chunk from an older build (the tab was open
 * across a deploy) reloads into the new one; anything else closes the viewer with a toast.
 */
export class LightboxBoundary extends React.Component<
  { onError: () => void; children?: React.ReactNode },
  { failed: boolean }
> {
  override state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  override componentDidCatch(error: unknown): void {
    if (isStaleBuildError(error) && reloadIntoNewBuild()) return
    console.error(error)
    toast.error(translate("media.previewFailed"))
    this.props.onError()
  }

  override render(): React.ReactNode {
    return this.state.failed ? null : this.props.children
  }
}
