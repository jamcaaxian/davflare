import * as React from "react"
import { Link, type ErrorComponentProps } from "@tanstack/react-router"
import { CompassIcon, RefreshCwIcon, TriangleAlertIcon } from "lucide-react"

import { LogoMark } from "@/components/logo"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { useT } from "@/lib/i18n"
import { isStaleBuildError, reloadIntoNewBuild } from "@/lib/stale-build"

export function NotFoundPage() {
  const t = useT()
  return (
    <div className="flex min-h-[70dvh] items-center justify-center p-6">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon" className="size-12 rounded-2xl">
            <CompassIcon className="size-6" />
          </EmptyMedia>
          <EmptyTitle>{t("shell.notFoundTitle")}</EmptyTitle>
          <EmptyDescription>{t("shell.notFoundDescription")}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Link
            to="/files/$"
            params={{ _splat: "" }}
            className={buttonVariants()}
          >
            {t("shell.backToFiles")}
          </Link>
        </EmptyContent>
      </Empty>
    </div>
  )
}

export function RouteErrorPage({ error, reset }: ErrorComponentProps) {
  const t = useT()
  // A chunk of an older build (the app was open across a deploy): load the new build instead.
  // `reloadIntoNewBuild` is idempotent per page and rate-limited, so a double render is harmless.
  const [reloading] = React.useState(
    () => isStaleBuildError(error) && reloadIntoNewBuild()
  )
  if (reloading) return <SplashScreen />
  if (import.meta.env.DEV) console.error(error)
  return (
    <div className="flex min-h-[70dvh] items-center justify-center p-6">
      <Empty>
        <EmptyHeader>
          <EmptyMedia
            variant="icon"
            className="size-12 rounded-2xl bg-destructive/10 text-destructive"
          >
            <TriangleAlertIcon className="size-6" />
          </EmptyMedia>
          <EmptyTitle>{t("shell.errorTitle")}</EmptyTitle>
          <EmptyDescription>{t("shell.errorDescription")}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="flex-row justify-center">
          <Button variant="secondary" onClick={reset}>
            {t("common.retry")}
          </Button>
          <Button onClick={() => window.location.reload()}>
            <RefreshCwIcon data-icon="inline-start" />
            {t("shell.reload")}
          </Button>
        </EmptyContent>
      </Empty>
    </div>
  )
}

/** Shown only when route loading takes long (slow session check, lazy chunk). */
export function SplashScreen() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-sidebar">
      <LogoMark className="size-11 animate-pulse opacity-80 [animation-duration:1.6s]" />
    </div>
  )
}
