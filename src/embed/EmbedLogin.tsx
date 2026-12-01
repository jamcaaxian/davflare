import * as React from "react"
import { useQueryClient } from "@tanstack/react-query"
import {
  ArrowRightIcon,
  CircleAlertIcon,
  EyeIcon,
  EyeOffIcon,
} from "lucide-react"

import { LogoMark } from "@/components/logo"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import { Spinner } from "@/components/ui/spinner"
import { meQueryOptions } from "@/features/auth"
import { authApi, isApiError } from "@/lib/api"
import { useT } from "@/lib/i18n"

import type { DriveController } from "./controller"
import { basicAuthHeader } from "./credentials"

/**
 * Sign-in for the embedded drive: HTTP Basic credentials checked against `/api/auth/me` (no cookie
 * session, no passkeys), saved to chrome.storage on success so the rest of the extension shares them.
 * Until then the drive keeps its current credentials.
 */
export function EmbedLogin({
  controller,
  initialUsername = "",
  rejected = false,
}: {
  controller: DriveController
  initialUsername?: string
  /** The stored credentials were refused by the instance. */
  rejected?: boolean
}) {
  const t = useT()
  const queryClient = useQueryClient()
  const [username, setUsername] = React.useState(initialUsername)
  const [password, setPassword] = React.useState("")
  const [reveal, setReveal] = React.useState(false)
  const [pending, setPending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(
    rejected ? t("auth.invalidCredentials") : null
  )

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const credentials = { username: username.trim(), password }
    setPending(true)
    setError(null)
    try {
      // Checked on their own: switching the drive's credentials first would swap this form for the
      // splash screen, and a refused password would come back to a fresh form without the error.
      const me = await authApi.me(basicAuthHeader(credentials))
      if (!me) {
        setError(t("auth.invalidCredentials"))
        return
      }
      await controller.persist(credentials)
      queryClient.setQueryData(meQueryOptions().queryKey, me)
    } catch (failure) {
      setError(
        isApiError(failure) && failure.status === 429
          ? t("auth.rateLimited")
          : t("common.networkError")
      )
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-sidebar px-4 py-10">
      <main className="flex w-full max-w-[25rem] flex-col items-center">
        <LogoMark className="mb-6 size-12" />
        <div className="w-full rounded-4xl bg-card p-7 shadow-float ring-1 ring-foreground/5 dark:ring-foreground/10">
          <div className="mb-6 space-y-1">
            <h1 className="text-xl font-semibold tracking-tight">
              {t("embed.signInTitle")}
            </h1>
            <p className="text-sm text-muted-foreground">
              {t("embed.signInBody")}
            </p>
          </div>
          <form onSubmit={onSubmit} noValidate>
            <FieldGroup className="gap-4">
              <Field>
                <FieldLabel htmlFor="embed-username">
                  {t("auth.username")}
                </FieldLabel>
                <Input
                  id="embed-username"
                  name="username"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  className="h-10"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="embed-password">
                  {t("auth.password")}
                </FieldLabel>
                <InputGroup className="h-10">
                  <InputGroupInput
                    id="embed-password"
                    name="password"
                    type={reveal ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    aria-invalid={error ? true : undefined}
                  />
                  <InputGroupAddon align="inline-end">
                    <InputGroupButton
                      size="icon-xs"
                      aria-label={
                        reveal ? t("auth.hidePassword") : t("auth.showPassword")
                      }
                      aria-pressed={reveal}
                      onClick={() => setReveal((value) => !value)}
                    >
                      {reveal ? <EyeOffIcon /> : <EyeIcon />}
                    </InputGroupButton>
                  </InputGroupAddon>
                </InputGroup>
              </Field>
              <div aria-live="polite">
                {error ? (
                  <p className="flex items-start gap-2 rounded-2xl bg-destructive/8 px-3.5 py-2.5 text-sm text-destructive">
                    <CircleAlertIcon className="mt-0.5 size-4 shrink-0" />
                    <span>{error}</span>
                  </p>
                ) : null}
              </div>
              <Button
                type="submit"
                size="lg"
                className="h-11 w-full"
                disabled={!username.trim() || !password || pending}
              >
                {pending ? (
                  <>
                    <Spinner />
                    {t("auth.signingIn")}
                  </>
                ) : (
                  <>
                    {t("auth.signIn")}
                    <ArrowRightIcon data-icon="inline-end" />
                  </>
                )}
              </Button>
            </FieldGroup>
          </form>
        </div>
      </main>
    </div>
  )
}
