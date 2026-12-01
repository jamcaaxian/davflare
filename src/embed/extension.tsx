import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "../index.css"
import "../app/i18n"
import "../features/registry"
import "../app/shell/builtin-commands"

import { translate } from "@/lib/i18n"

import { chromeCredentialStore, watchStoredCredentials } from "./chrome"
import { createDriveController, type DriveView } from "./controller"
import { EmbedApp } from "./EmbedApp"
import { syncThemeWithExtension } from "./theme"

/**
 * Entry of the page `extension/drive/drive-frame.html`, which `drive/drive.js` (src/embed/loader.ts)
 * puts in an iframe inside `bookmarks.html`. It exposes the same `window.DavflareDrive` contract:
 * `mount(target, instanceUrl)` and `reload()`; with `?instance=<url>` it mounts itself.
 */
const view: DriveView = {
  render(target, controller) {
    const root = createRoot(target)
    root.render(
      <StrictMode>
        <EmbedApp controller={controller} />
      </StrictMode>
    )
    return () => root.unmount()
  },
  renderInvalid(target) {
    target.textContent = translate("embed.invalidInstance")
  },
}

const controller = createDriveController({
  store: chromeCredentialStore(),
  view,
})

window.DavflareDrive = {
  mount: (target, instanceUrl) => void controller.mount(target, instanceUrl),
  reload: () => void controller.reload(),
}

syncThemeWithExtension()
// Credentials saved in the extension's settings view apply here at once, without a reload.
watchStoredCredentials(() => void controller.credentialsChanged())

const root = document.getElementById("root")
const instance = new URLSearchParams(window.location.search).get("instance")
if (root && instance) void controller.mount(root, instance)
