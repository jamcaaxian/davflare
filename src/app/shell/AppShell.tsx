import * as React from "react"
import { useQueryClient } from "@tanstack/react-query"
import { Outlet, useRouter } from "@tanstack/react-router"
import { toast } from "sonner"

import { PageChromeProvider } from "@/components/page-chrome"
import { ScrollContainerProvider } from "@/components/scroll-container"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { meQueryOptions } from "@/features/auth"
import { getApiConfig, sessionEvents } from "@/lib/api"
import { translate, useT } from "@/lib/i18n"

import { AppSidebar } from "./AppSidebar"
import { CommandPalette } from "./CommandPalette"
import { FeatureHosts } from "./FeatureHosts"
import { MobileTabBar } from "./MobileTabBar"
import { Topbar } from "./Topbar"

/**
 * Any 401 from an API call means the session is gone: back to sign-in, keep the place. The
 * extension's embed has no session to expire: a 401 there means the saved password was refused, and
 * the embed swaps the drive for its own sign-in form, which says so.
 */
function useSessionExpiry() {
  const router = useRouter()
  const queryClient = useQueryClient()
  React.useEffect(
    () =>
      sessionEvents.onExpired(() => {
        if (router.state.location.pathname === "/login") return
        queryClient.setQueryData(meQueryOptions().queryKey, null)
        if (getApiConfig().mode === "embed") return
        toast(translate("shell.sessionExpired"), { id: "session-expired" })
        void router.navigate({
          to: "/login",
          search: { redirect: router.state.location.href },
        })
      }),
    [router, queryClient]
  )
}

function initialSidebarOpen(): boolean {
  return !document.cookie.split("; ").includes("sidebar_state=false")
}

/**
 * The signed-in layout: inset sidebar, a floating content panel with its own scroller, top bar
 * slots, phone tab bar, the command palette and every feature host.
 */
export function AppShell() {
  const t = useT()
  const [scroller, setScroller] = React.useState<HTMLDivElement | null>(null)
  const [defaultOpen] = React.useState(initialSidebarOpen)
  useSessionExpiry()

  return (
    <PageChromeProvider>
      <SidebarProvider defaultOpen={defaultOpen}>
        <button
          type="button"
          className="sr-only z-50 rounded-full bg-background px-4 py-2 text-sm font-medium shadow-float focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
          onClick={() => scroller?.focus()}
        >
          {t("shell.skipToContent")}
        </button>
        <AppSidebar />
        <SidebarInset className="h-svh min-h-0 overflow-hidden md:h-[calc(100svh-1rem)]">
          <Topbar scroller={scroller} />
          <div
            ref={setScroller}
            id="app-main"
            tabIndex={-1}
            data-scroll-restoration-id="app-main"
            className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain outline-none"
          >
            <ScrollContainerProvider value={scroller}>
              <Outlet />
            </ScrollContainerProvider>
          </div>
        </SidebarInset>
        <MobileTabBar />
        <CommandPalette />
        <FeatureHosts />
      </SidebarProvider>
    </PageChromeProvider>
  )
}
