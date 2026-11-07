import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "./index.css"
import { Button } from "@/components/ui/button"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <div className="flex min-h-svh items-center justify-center">
      <Button>Davflare</Button>
    </div>
  </StrictMode>
)
