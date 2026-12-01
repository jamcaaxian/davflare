/**
 * `drive/drive.js`: what `extension/bookmarks.html` loads. The v2 app brings Tailwind's global
 * reset, `:root` tokens and a `<html>` theme class, which must not leak into the extension's own
 * page, so it lives in an extension-origin iframe (`drive-frame.html`; the instance's
 * `X-Frame-Options` does not apply to it). This file keeps the contract the page uses:
 * `window.DavflareDrive.mount(target, instanceUrl)` and `reload()`.
 */

export const FRAME_PAGE = "drive/drive-frame.html"

export interface DriveHost {
  mount(target: HTMLElement, instanceUrl: string): void
  reload(): void
}

export function createDriveHost(
  frameUrl: (instanceUrl: string) => string = defaultFrameUrl
): DriveHost {
  let frame: HTMLIFrameElement | null = null
  let target: HTMLElement | null = null
  let mountedUrl = ""

  function build(nextTarget: HTMLElement, instanceUrl: string) {
    frame?.remove()
    nextTarget.replaceChildren()
    const next = nextTarget.ownerDocument.createElement("iframe")
    next.title = "Davflare drive"
    next.src = frameUrl(instanceUrl)
    next.style.cssText =
      "display:block;width:100%;height:100%;border:0;background:transparent"
    nextTarget.append(next)
    frame = next
    target = nextTarget
    mountedUrl = instanceUrl
  }

  return {
    mount(nextTarget, instanceUrl) {
      // The same view again keeps its state (route, selection, open folder).
      if (
        frame?.isConnected &&
        target === nextTarget &&
        mountedUrl === instanceUrl
      )
        return
      build(nextTarget, instanceUrl)
    },
    reload() {
      const inner = frame?.contentWindow as Window | null | undefined
      if (inner?.DavflareDrive) inner.DavflareDrive.reload()
      else if (target && mountedUrl) build(target, mountedUrl)
    },
  }
}

function defaultFrameUrl(instanceUrl: string): string {
  return `${FRAME_PAGE}?instance=${encodeURIComponent(instanceUrl)}`
}

window.DavflareDrive = createDriveHost()
