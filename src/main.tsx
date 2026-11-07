import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "./index.css"
import "./app/i18n"
import "./features/registry"
import "./app/shell/builtin-commands"

import { App } from "./app/App"
import { applyLegacyRedirect } from "./app/legacy-redirect"

// Old `#/folder/` and `?p=` links become real paths before the router reads the URL.
applyLegacyRedirect()

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
