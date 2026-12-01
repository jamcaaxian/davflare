import type { QueryClient } from "@tanstack/react-query"
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Outlet,
  redirect,
  type RouterHistory,
} from "@tanstack/react-router"

import { LoginPage } from "@/features/auth/LoginPage"
import { meQueryOptions, safeRedirect } from "@/features/auth/session"
import { FilesPage } from "@/features/files/FilesPage"
import type { ViewMode } from "@/lib/prefs"

import { AppShell } from "./shell/AppShell"
import {
  NotFoundPage,
  RouteErrorPage,
  SplashScreen,
} from "./shell/system-pages"

export interface RouterContext {
  queryClient: QueryClient
}

/* ---------------------------------------------------------------------------------------------- */
/* Search params (typed). Absent keys are omitted from URLs.                                       */

export interface FilesSearch {
  /** Overrides the saved view for this URL (shareable). */
  view?: ViewMode
  /** Filter / search within the folder. TODO(wave2:files) */
  q?: string
  /** Key of a file to open in the lightbox. TODO(wave2:media) */
  preview?: string
}

const VIEWS: readonly ViewMode[] = ["grid", "list", "photos"]

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined
}

export function validateFilesSearch(
  search: Record<string, unknown>
): FilesSearch {
  return {
    view: VIEWS.includes(search.view as ViewMode)
      ? (search.view as ViewMode)
      : undefined,
    q: optionalString(search.q),
    preview: optionalString(search.preview),
  }
}

export interface LoginSearch {
  redirect?: string
}

/* ---------------------------------------------------------------------------------------------- */

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
  notFoundComponent: NotFoundPage,
  errorComponent: RouteErrorPage,
})

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  validateSearch: (search: Record<string, unknown>): LoginSearch => ({
    redirect: optionalString(search.redirect),
  }),
  beforeLoad: async ({ context, search }) => {
    const me = await context.queryClient.ensureQueryData(meQueryOptions())
    if (me) throw redirect({ href: safeRedirect(search.redirect) })
  },
  component: LoginPage,
})

/** Everything behind sign-in shares the shell. */
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "_app",
  beforeLoad: async ({ context, location }) => {
    const me = await context.queryClient.ensureQueryData(meQueryOptions())
    if (!me)
      throw redirect({ to: "/login", search: { redirect: location.href } })
    return { me }
  },
  component: AppShell,
})

const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/files/$", params: { _splat: "" } })
  },
})

const filesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/files/$",
  validateSearch: validateFilesSearch,
  component: FilesPage,
})

const photosRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/photos",
  component: lazyRouteComponent(
    () => import("@/features/media/PhotosPage"),
    "PhotosPage"
  ),
})

const recentRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/recent",
  component: lazyRouteComponent(
    () => import("@/features/files/RecentPage"),
    "RecentPage"
  ),
})

const sharesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/shares",
  component: lazyRouteComponent(
    () => import("@/features/shares/SharesPage"),
    "SharesPage"
  ),
})

const requestsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/requests",
  component: lazyRouteComponent(
    () => import("@/features/requests/RequestsPage"),
    "RequestsPage"
  ),
})

const imagesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/images",
  component: lazyRouteComponent(
    () => import("@/features/images/ImagesPage"),
    "ImagesPage"
  ),
})

const sitesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/sites",
  component: lazyRouteComponent(
    () => import("@/features/sites/SitesPage"),
    "SitesPage"
  ),
})

const trashRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/trash",
  component: lazyRouteComponent(
    () => import("@/features/trash/TrashPage"),
    "TrashPage"
  ),
})

const settingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/settings/{-$section}",
  component: lazyRouteComponent(
    () => import("@/features/settings/SettingsPage"),
    "SettingsPage"
  ),
})

const setupRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/setup",
  component: lazyRouteComponent(
    () => import("@/features/settings/SetupPage"),
    "SetupPage"
  ),
})

const playgroundRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/playground",
  component: lazyRouteComponent(
    () => import("@/features/playground/PlaygroundPage"),
    "PlaygroundPage"
  ),
})

export const routeTree = rootRoute.addChildren([
  loginRoute,
  appRoute.addChildren([
    indexRoute,
    filesRoute,
    photosRoute,
    recentRoute,
    sharesRoute,
    requestsRoute,
    imagesRoute,
    sitesRoute,
    trashRoute,
    settingsRoute,
    setupRoute,
    playgroundRoute,
  ]),
])

export function createAppRouter({
  queryClient,
  history,
}: {
  queryClient: QueryClient
  /** Hash history for the extension embed; browser history otherwise. */
  history?: RouterHistory
}) {
  return createRouter({
    routeTree,
    history,
    context: { queryClient },
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
    defaultPendingComponent: SplashScreen,
    defaultPendingMs: 400,
    scrollRestoration: true,
    trailingSlash: "never",
  })
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>
  }
}
