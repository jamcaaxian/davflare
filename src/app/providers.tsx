import type * as React from "react"
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query"

import { MotionProvider } from "@/components/motion"
import { ThemeProvider } from "@/components/theme-provider"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { I18nProvider } from "@/lib/i18n"

/** Everything every screen needs (the router lives inside so routes can use all of it). */
export function AppProviders({
  queryClient,
  children,
}: {
  queryClient: QueryClient
  children: React.ReactNode
}) {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <I18nProvider>
          <TooltipProvider delay={500}>
            <MotionProvider>{children}</MotionProvider>
            <Toaster
              position="bottom-right"
              offset={{ bottom: "var(--toast-offset-bottom)" }}
              mobileOffset={{ bottom: "var(--toast-mobile-offset-bottom)" }}
            />
          </TooltipProvider>
        </I18nProvider>
      </ThemeProvider>
    </QueryClientProvider>
  )
}
