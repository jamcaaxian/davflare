import * as React from "react"
import { QueryClient, useQuery, useQueryClient } from "@tanstack/react-query"
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router"

import { AppProviders } from "@/app/providers"
import { createQueryClient } from "@/app/query-client"
import { createAppRouter } from "@/app/router"
import { SplashScreen } from "@/app/shell/system-pages"
import { meQueryOptions } from "@/features/auth"
import { Button } from "@/components/ui/button"
import { sessionEvents } from "@/lib/api"
import { useT } from "@/lib/i18n"

import { getChrome } from "./chrome"
import type { DriveController, DriveState } from "./controller"
import { EmbedLogin } from "./EmbedLogin"

function useDriveState(controller: DriveController): DriveState {
  return React.useSyncExternalStore(controller.subscribe, controller.getState)
}

/** `/api/*` sends no CORS headers, so Chrome must have granted the instance origin to the extension. */
function PermissionGate({
  origin,
  children,
}: {
  origin: string
  children: React.ReactNode
}) {
  const t = useT()
  const permissions = getChrome()?.permissions
  const [granted, setGranted] = React.useState<boolean | null>(
    permissions ? null : true
  )
  const pattern = `${origin}/*`
  React.useEffect(() => {
    if (!permissions) return
    let alive = true
    permissions
      .contains({ origins: [pattern] })
      .then((value) => alive && setGranted(value))
      .catch(() => alive && setGranted(false))
    return () => {
      alive = false
    }
  }, [permissions, pattern])

  if (granted) return children
  if (granted === null) return <SplashScreen />
  return (
    <div className="flex min-h-dvh items-center justify-center bg-sidebar p-6">
      <div className="max-w-md text-center">
        <h1 className="text-lg font-semibold">{t("embed.grantTitle")}</h1>
        <p className="mt-2 mb-5 text-sm text-muted-foreground">
          {t("embed.grantBody")}
        </p>
        <Button
          onClick={() => {
            // Must run inside the click: chrome.permissions.request needs a user gesture.
            permissions
              ?.request({ origins: [pattern] })
              .then(setGranted)
              .catch(() => undefined)
          }}
        >
          {t("embed.grantButton")}
        </Button>
      </div>
    </div>
  )
}

function DriveRouter({ queryClient }: { queryClient: QueryClient }) {
  // The extension page's URL must not change: routes live in memory, and the drive opens on Files.
  const router = React.useMemo(
    () =>
      createAppRouter({
        queryClient,
        history: createMemoryHistory({ initialEntries: ["/files"] }),
      }),
    [queryClient]
  )
  return <RouterProvider router={router} />
}

function Drive({
  controller,
  origin,
}: {
  controller: DriveController
  origin: string
}) {
  const t = useT()
  const queryClient = useQueryClient()
  const { credentials, epoch, lastUsername } = useDriveState(controller)
  const me = useQuery({ ...meQueryOptions(), enabled: credentials !== null })

  // reload(): everything on screen is refetched (and the credentials were re-read from chrome.storage).
  const seenEpoch = React.useRef(epoch)
  React.useEffect(() => {
    if (seenEpoch.current === epoch) return
    seenEpoch.current = epoch
    void queryClient.invalidateQueries()
  }, [epoch, queryClient])

  // Signing out in the app (or a 401 mid-session) empties `["me"]`: a sign-out forgets the saved
  // credentials, an expiry keeps them so the form can prefill the username.
  const expired = React.useRef(false)
  const wasSignedIn = React.useRef(false)
  React.useEffect(
    () =>
      sessionEvents.onExpired(() => {
        expired.current = true
      }),
    []
  )
  const signedIn = Boolean(me.data)
  React.useEffect(() => {
    if (signedIn) {
      wasSignedIn.current = true
      expired.current = false
    } else if (wasSignedIn.current && me.data === null) {
      wasSignedIn.current = false
      if (!expired.current) void controller.signOut()
      expired.current = false
    }
  }, [signedIn, me.data, controller])

  if (!credentials)
    return <EmbedLogin controller={controller} initialUsername={lastUsername} />
  if (me.isPending) return <SplashScreen />
  if (me.isError)
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-sidebar p-6 text-center">
        <p className="text-sm text-muted-foreground">
          {t("embed.connectFailed", { instance: origin })}
        </p>
        <Button onClick={() => void me.refetch()}>{t("common.retry")}</Button>
      </div>
    )
  if (me.data === null)
    return (
      <EmbedLogin
        controller={controller}
        initialUsername={credentials.username}
        rejected
      />
    )
  return <DriveRouter queryClient={queryClient} />
}

/** The v2 app as the extension's drive view: Basic auth, in-memory routing, no cookie features. */
export function EmbedApp({ controller }: { controller: DriveController }) {
  const { origin } = useDriveState(controller)
  // One cache per instance: nothing fetched from another instance may be shown.
  const queryClient = React.useMemo(() => createQueryClient(), [origin])
  if (!origin) return null
  return (
    <AppProviders queryClient={queryClient}>
      <PermissionGate origin={origin}>
        <Drive controller={controller} origin={origin} />
      </PermissionGate>
    </AppProviders>
  )
}
