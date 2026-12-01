import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { CONFIG, ME, renderApp } from "@/test/app-harness"
import { routeFetch } from "@/test/render-providers"

const webauthn = vi.hoisted(() => ({
  supported: true,
  autofill: false,
  start: vi.fn(),
}))

vi.mock("@simplewebauthn/browser", () => ({
  browserSupportsWebAuthn: () => webauthn.supported,
  browserSupportsWebAuthnAutofill: async () => webauthn.autofill,
  startAuthentication: (args: unknown) => webauthn.start(args),
  startRegistration: vi.fn(),
  WebAuthnError: class WebAuthnError extends Error {},
  WebAuthnAbortService: { cancelCeremony: vi.fn() },
}))

const LOGIN = {
  username: "ada",
  session: ME.session,
}
const ASSERTION = {
  id: "cred",
  rawId: "cred",
  response: {},
  type: "public-key",
  clientExtensionResults: {},
}

beforeEach(() => {
  webauthn.supported = true
  webauthn.autofill = false
  webauthn.start.mockReset().mockResolvedValue(ASSERTION)
})
afterEach(() => vi.unstubAllGlobals())

const signedOut = {
  "GET /api/auth/me": { status: 401 },
  "GET /api/config": { json: CONFIG },
}
const options = {
  "POST /api/auth/passkeys/login/options": {
    json: { challenge: "abc", rpId: "drive.test" },
  },
}

describe("LoginPage passkeys", () => {
  it("signs in with a passkey and lands in the app", async () => {
    const user = userEvent.setup()
    const api = routeFetch({
      ...signedOut,
      ...options,
      "POST /api/auth/passkeys/login/verify": { json: LOGIN },
    })
    const { router } = renderApp("/login")
    await user.click(
      await screen.findByRole("button", { name: "Sign in with a passkey" })
    )
    await waitFor(() =>
      expect(api.find("POST", "/api/auth/passkeys/login/verify")).toHaveLength(
        1
      )
    )
    expect(
      api.find("POST", "/api/auth/passkeys/login/verify")[0]!.body
    ).toEqual({ response: ASSERTION })
    expect(webauthn.start).toHaveBeenCalledWith(
      expect.objectContaining({ useBrowserAutofill: false })
    )
    await waitFor(
      () => expect(router.state.location.pathname).toMatch(/^\/files/),
      { timeout: 10_000 }
    )
  }, 20_000)

  it("stays quiet-but-informative when the prompt is cancelled", async () => {
    const user = userEvent.setup()
    webauthn.start.mockRejectedValue(
      Object.assign(new Error("cancelled"), { name: "NotAllowedError" })
    )
    const api = routeFetch({
      ...signedOut,
      ...options,
      "POST /api/auth/passkeys/login/verify": { json: LOGIN },
    })
    renderApp("/login")
    await user.click(
      await screen.findByRole("button", { name: "Sign in with a passkey" })
    )
    expect(
      await screen.findByText("Passkey sign-in was cancelled.")
    ).toBeInTheDocument()
    expect(api.find("POST", "/api/auth/passkeys/login/verify")).toHaveLength(0)
    expect(
      screen.getByRole("button", { name: "Sign in with a passkey" })
    ).toBeEnabled()
  })

  it("explains an unknown passkey (401 passkey_invalid)", async () => {
    const user = userEvent.setup()
    routeFetch({
      ...signedOut,
      ...options,
      "POST /api/auth/passkeys/login/verify": {
        status: 401,
        json: { error: "passkey_invalid" },
      },
    })
    renderApp("/login")
    await user.click(
      await screen.findByRole("button", { name: "Sign in with a passkey" })
    )
    expect(await screen.findByText(/couldn't be verified/)).toBeInTheDocument()
  })

  it("hides the passkey button when the browser has no WebAuthn", async () => {
    webauthn.supported = false
    routeFetch(signedOut)
    renderApp("/login")
    await screen.findByRole("button", { name: "Sign in" })
    expect(
      screen.queryByRole("button", { name: "Sign in with a passkey" })
    ).not.toBeInTheDocument()
    expect(screen.getByLabelText("Username")).toHaveAttribute(
      "autocomplete",
      "username"
    )
  })

  it("starts conditional UI in the username field when the browser supports it", async () => {
    webauthn.autofill = true
    webauthn.start.mockImplementation(() => new Promise(() => {})) // waits for the user to pick
    routeFetch({ ...signedOut, ...options })
    renderApp("/login")
    await waitFor(() =>
      expect(webauthn.start).toHaveBeenCalledWith(
        expect.objectContaining({ useBrowserAutofill: true })
      )
    )
    expect(screen.getByLabelText("Username")).toHaveAttribute(
      "autocomplete",
      "username webauthn"
    )
  })
})
