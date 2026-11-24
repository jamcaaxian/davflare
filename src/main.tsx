import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "./index.css"
import "./app/i18n"
import "./features/registry"
import "./app/shell/builtin-commands"

import { App } from "./app/App"
import { applyLegacyRedirect } from "./app/legacy-redirect"
import { installStaleBuildRecovery } from "./lib/stale-build"

// Old `#/folder/` and `?p=` links become real paths before the router reads the URL.
applyLegacyRedirect()
// Chunks of an older build (the tab was open across a deploy) lead into the new build, not a crash.
installStaleBuildRecovery()

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
