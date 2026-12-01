import { RouterProvider } from "@tanstack/react-router"

import { AppProviders } from "./providers"
import { queryClient } from "./query-client"
import { createAppRouter } from "./router"

export const router = createAppRouter({ queryClient })

export function App() {
  return (
    <AppProviders queryClient={queryClient}>
      <RouterProvider router={router} />
    </AppProviders>
  )
}
