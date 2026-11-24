import * as React from "react"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { WebAuthnAbortService } from "@simplewebauthn/browser"
import {
  ArrowRightIcon,
  CircleAlertIcon,
  EyeIcon,
  EyeOffIcon,
  FingerprintIcon,
  LanguagesIcon,
  MoonIcon,
  SunIcon,
} from "lucide-react"

import { LogoMark } from "@/components/logo"
import { useTheme } from "@/components/theme-provider"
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
import { useDocumentTitle } from "@/components/page-chrome"
import { isApiError } from "@/lib/api"
import { useLocale, useT } from "@/lib/i18n"
import { usePrefs } from "@/lib/prefs"
import { cn } from "@/lib/utils"

import {
  passkeysAutofillSupported,
  passkeysSupported,
  usePasskeySignIn,
} from "./passkey"
import { safeRedirect, useSignIn } from "./session"

export function LoginPage() {
  const t = useT()
  const navigate = useNavigate()
  const { redirect } = useSearch({ from: "/login" })
  const signIn = useSignIn()
  const [username, setUsername] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [reveal, setReveal] = React.useState(false)
  const [cancelled, setCancelled] = React.useState(false)
  const passkey = usePasskeySignIn()
  const autofill = usePasskeySignIn()
  const canUsePasskey = React.useMemo(() => passkeysSupported(), [])
  useDocumentTitle(t("auth.signIn"))

  const goHome = React.useCallback(
    () => navigate({ to: safeRedirect(redirect), replace: true }),
    [navigate, redirect]
  )

  // Conditional UI: where the browser supports it, saved passkeys appear in the username field.
  const startAutofill = autofill.mutate
  React.useEffect(() => {
    if (!canUsePasskey) return
    let alive = true
    void passkeysAutofillSupported().then((supported) => {
      if (alive && supported)
        startAutofill(
          { autofill: true },
          { onSuccess: (response) => response && void goHome() }
        )
    })
    return () => {
      alive = false
      WebAuthnAbortService.cancelCeremony()
    }
  }, [canUsePasskey, startAutofill, goHome])

  const errorMessage = React.useMemo(() => {
    const passkeyError = passkey.error ?? autofill.error
    const error = passkeyError ?? signIn.error
    if (!error) return cancelled ? t("auth.passkeyCancelled") : null
    if (isApiError(error)) {
      if (error.status === 401)
        return passkeyError
          ? t("auth.passkeyInvalid")
          : t("auth.invalidCredentials")
      if (error.status === 429) return t("auth.rateLimited")
      if (error.status === 403 && error.code === "not_configured")
        return t("auth.notConfigured")
      if (error.isNetwork) return t("common.networkError")
    }
    return t("common.unknownError")
  }, [signIn.error, passkey.error, autofill.error, cancelled, t])

  function onPasskey() {
    setCancelled(false)
    signIn.reset()
    autofill.reset()
    passkey.mutate(
      { autofill: false },
      {
        onSuccess: (response) => {
          if (response) void goHome()
          else setCancelled(true)
        },
      }
    )
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (signIn.isPending) return
    setCancelled(false)
    passkey.reset()
    autofill.reset()
    signIn.mutate(
      { username: username.trim(), password },
      { onSuccess: () => void goHome() }
    )
  }

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-sidebar px-4 py-10">
      <Backdrop />

      <main className="relative z-10 flex w-full max-w-[25rem] animate-in flex-col items-center duration-500 ease-out-strong fade-in-0 slide-in-from-bottom-3">
        <div className="mb-7 flex flex-col items-center gap-4 text-center">
          <LogoMark className="size-14 drop-shadow-[0_8px_20px_oklch(0.6_0.18_45/0.35)]" />
          <p className="max-w-[24rem] text-[0.9375rem] text-balance text-muted-foreground">
            {t("auth.tagline")}
          </p>
        </div>

        <div className="w-full rounded-4xl bg-card p-7 shadow-float ring-1 ring-foreground/5 sm:p-8 dark:ring-foreground/10">
          <div className="mb-6 space-y-1">
            <h1 className="text-xl font-semibold tracking-tight">
              {t("auth.title")}
            </h1>
            <p className="text-sm text-muted-foreground">
              {t("auth.subtitle")}
            </p>
          </div>

          <form onSubmit={onSubmit} noValidate>
            <FieldGroup className="gap-4">
              <Field>
                <FieldLabel htmlFor="login-username">
                  {t("auth.username")}
                </FieldLabel>
                <Input
                  id="login-username"
                  name="username"
                  autoComplete={
                    canUsePasskey ? "username webauthn" : "username"
                  }
                  autoCapitalize="none"
                  spellCheck={false}
                  autoFocus
                  required
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  className="h-10"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="login-password">
                  {t("auth.password")}
                </FieldLabel>
                <InputGroup className="h-10">
                  <InputGroupInput
                    id="login-password"
                    name="password"
                    type={reveal ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    aria-invalid={errorMessage ? true : undefined}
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

              <div aria-live="polite" className="min-h-0">
                {errorMessage ? (
                  <p className="flex animate-in items-start gap-2 rounded-2xl bg-destructive/8 px-3.5 py-2.5 text-sm text-destructive duration-200 fade-in-0">
                    <CircleAlertIcon className="mt-0.5 size-4 shrink-0" />
                    <span>{errorMessage}</span>
                  </p>
                ) : null}
              </div>

              <Button
                type="submit"
                size="lg"
                className="mt-1 h-11 w-full text-[0.9375rem]"
                disabled={!username.trim() || !password || signIn.isPending}
              >
                {signIn.isPending ? (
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

          {canUsePasskey ? (
            <>
              <div
                className="my-5 flex items-center gap-3 text-xs text-muted-foreground"
                role="separator"
              >
                <span className="h-px flex-1 bg-border" />
                {t("auth.orDivider")}
                <span className="h-px flex-1 bg-border" />
              </div>
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="h-11 w-full text-[0.9375rem]"
                disabled={passkey.isPending || signIn.isPending}
                onClick={onPasskey}
              >
                {passkey.isPending ? (
                  <>
                    <Spinner />
                    {t("auth.passkeyWaiting")}
                  </>
                ) : (
                  <>
                    <FingerprintIcon data-icon="inline-start" />
                    {t("auth.passkeySignIn")}
                  </>
                )}
              </Button>
            </>
          ) : null}
        </div>

        <LoginFooter />
      </main>
    </div>
  )
}

function LoginFooter() {
  const t = useT()
  const locale = useLocale()
  const setLanguage = usePrefs((state) => state.setLanguage)
  const { resolvedTheme, setTheme } = useTheme()
  return (
    <footer className="mt-6 flex w-full items-center justify-between px-2 text-xs text-muted-foreground">
      <span className="numeric tracking-wide">{t("auth.footer")}</span>
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          className="h-7 gap-1.5 px-2.5 text-xs text-muted-foreground"
          onClick={() => setLanguage(locale === "zh" ? "en" : "zh")}
        >
          <LanguagesIcon className="size-3.5" />
          {locale === "zh" ? "English" : "中文"}
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7 text-muted-foreground"
          aria-label={
            resolvedTheme === "dark"
              ? t("shell.useThemeLight")
              : t("shell.useThemeDark")
          }
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
        >
          {resolvedTheme === "dark" ? (
            <SunIcon className="size-3.5" />
          ) : (
            <MoonIcon className="size-3.5" />
          )}
        </Button>
      </div>
    </footer>
  )
}

/** Soft brand light behind the card, with a quiet dot grid that fades towards the edges. */
function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      <div
        className={cn(
          "absolute -top-[30%] left-1/2 h-[70vh] w-[90vw] max-w-[60rem] -translate-x-1/2 rounded-full blur-3xl",
          "bg-[radial-gradient(closest-side,oklch(0.75_0.17_55/0.28),transparent)]",
          "dark:bg-[radial-gradient(closest-side,oklch(0.7_0.17_50/0.22),transparent)]"
        )}
      />
      <div
        className={cn(
          "absolute -bottom-[35%] left-[15%] h-[60vh] w-[60vw] rounded-full blur-3xl",
          "bg-[radial-gradient(closest-side,oklch(0.75_0.12_245/0.16),transparent)]",
          "dark:bg-[radial-gradient(closest-side,oklch(0.6_0.13_245/0.18),transparent)]"
        )}
      />
      <div
        className="absolute inset-0 opacity-[0.5] dark:opacity-[0.35]"
        style={{
          backgroundImage:
            "radial-gradient(color-mix(in oklch, var(--foreground) 14%, transparent) 1px, transparent 1px)",
          backgroundSize: "22px 22px",
          maskImage:
            "radial-gradient(ellipse 70% 60% at 50% 45%, black 20%, transparent 75%)",
          WebkitMaskImage:
            "radial-gradient(ellipse 70% 60% at 50% 45%, black 20%, transparent 75%)",
        }}
      />
    </div>
  )
}
