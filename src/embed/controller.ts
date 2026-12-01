import { configureApi } from "@/lib/api/client"

import type { CredentialStore } from "./chrome"
import {
  basicAuthHeader,
  instanceOrigin,
  sameCredentials,
  type Credentials,
} from "./credentials"

/**
 * The state machine behind `window.DavflareDrive`:
 *
 * - `mount(target, url)` points the API at the instance, reads the credentials (chrome.storage is
 *   authoritative: it overwrites whatever the app held, including "nothing") and renders the app.
 *   The same target + address again is a no-op; a different address tears the view down first, so
 *   nothing from the old instance survives.
 * - `reload()` re-reads the credentials and bumps `epoch`; the view refetches its data.
 * - `credentialsChanged()` does the same when chrome.storage changed elsewhere (the extension's
 *   settings view), unless the stored credentials are the ones already in use.
 */

export interface DriveState {
  /** Instance origin; `null` until the first successful mount. */
  origin: string | null
  credentials: Credentials | null
  /** The last username seen (prefills the form after a sign-out or an expiry). */
  lastUsername: string
  /** Incremented by `reload()`: the view refetches everything when it changes. */
  epoch: number
}

export interface DriveView {
  /** Renders the app into `target` and returns the function that tears it down. */
  render(target: HTMLElement, controller: DriveController): () => void
  /** Shown instead of the app when the instance URL cannot be used. */
  renderInvalid(target: HTMLElement): void
}

export interface DriveController {
  mount(target: HTMLElement, instanceUrl: string): Promise<void>
  reload(): Promise<void>
  credentialsChanged(): Promise<void>
  getState(): DriveState
  subscribe(listener: () => void): () => void
  /** Save validated credentials to chrome.storage and use them. */
  persist(credentials: Credentials): Promise<void>
  /** Sign out: forget the credentials here and in chrome.storage. */
  signOut(): Promise<void>
}

export function createDriveController(deps: {
  store: CredentialStore
  view: DriveView
}): DriveController {
  let state: DriveState = {
    origin: null,
    credentials: null,
    lastUsername: "",
    epoch: 0,
  }
  const listeners = new Set<() => void>()
  let target: HTMLElement | null = null
  let instanceUrl = ""
  let unmountView: (() => void) | null = null
  /** Guards against an older `mount`/`reload` finishing after a newer one started. */
  let generation = 0

  const emit = () => listeners.forEach((listener) => listener())
  const set = (next: Partial<DriveState>) => {
    state = { ...state, ...next }
    if (next.credentials) state.lastUsername = next.credentials.username
    emit()
  }

  function apply(origin: string, credentials: Credentials | null) {
    configureApi({
      mode: "embed",
      baseUrl: origin,
      // Read per request: a login or sign-out takes effect without reconfiguring.
      headers: (): Record<string, string> =>
        state.credentials
          ? { Authorization: basicAuthHeader(state.credentials) }
          : {},
    })
    state = {
      ...state,
      origin,
      credentials,
      lastUsername: credentials?.username ?? state.lastUsername,
    }
  }

  function teardown() {
    unmountView?.()
    unmountView = null
  }

  async function mount(nextTarget: HTMLElement, nextUrl: string) {
    const origin = instanceOrigin(nextUrl)
    if (!origin) {
      generation++
      teardown()
      target = nextTarget
      instanceUrl = nextUrl
      state = { ...state, origin: null }
      deps.view.renderInvalid(nextTarget)
      return
    }
    if (unmountView && target === nextTarget && state.origin === origin) {
      instanceUrl = nextUrl
      return
    }
    const mine = ++generation
    teardown()
    target = nextTarget
    instanceUrl = nextUrl
    const credentials = await deps.store.read()
    if (mine !== generation) return
    apply(origin, credentials)
    unmountView = deps.view.render(nextTarget, controller)
  }

  async function reload() {
    if (!target || !instanceUrl || state.origin === null) return
    const mine = ++generation
    const credentials = await deps.store.read()
    if (mine !== generation) return
    set({ credentials, epoch: state.epoch + 1 })
  }

  async function credentialsChanged() {
    if (!unmountView) return
    const credentials = await deps.store.read()
    if (!unmountView || sameCredentials(credentials, state.credentials)) return
    set({ credentials, epoch: state.epoch + 1 })
  }

  const controller: DriveController = {
    mount,
    reload,
    credentialsChanged,
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async persist(credentials) {
      await deps.store.write(credentials)
      set({ credentials })
    },
    async signOut() {
      set({ credentials: null })
      await deps.store.clear()
    },
  }
  return controller
}
