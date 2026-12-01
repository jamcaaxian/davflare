import { afterEach, describe, expect, it, vi } from "vitest"

import { apiUrl, configureApi, getApiConfig } from "@/lib/api/client"

import type { CredentialStore } from "./chrome"
import {
  createDriveController,
  type DriveController,
  type DriveView,
} from "./controller"
import type { Credentials } from "./credentials"

function setup(
  initial: Credentials | null = { username: "ada", password: "pw" }
) {
  let stored = initial
  const store: CredentialStore = {
    read: vi.fn(async () => stored),
    write: vi.fn(async (credentials) => void (stored = credentials)),
    clear: vi.fn(async () => void (stored = null)),
  }
  const unmounts: Array<ReturnType<typeof vi.fn>> = []
  const view: DriveView = {
    render: vi.fn(() => {
      const unmount = vi.fn()
      unmounts.push(unmount)
      return unmount
    }),
    renderInvalid: vi.fn(
      (target: HTMLElement) => void (target.textContent = "invalid")
    ),
  }
  const controller: DriveController = createDriveController({ store, view })
  return {
    controller,
    store,
    view,
    unmounts,
    setStored: (value: Credentials | null) => void (stored = value),
  }
}

afterEach(() => configureApi({ mode: "web", baseUrl: "", headers: () => ({}) }))

describe("embed API configuration", () => {
  it("points the API at the instance origin with Basic auth", async () => {
    const { controller } = setup()
    await controller.mount(
      document.createElement("div"),
      "https://drive.example.com/anything"
    )
    const config = getApiConfig()
    expect(config.mode).toBe("embed")
    expect(config.baseUrl).toBe("https://drive.example.com")
    expect(apiUrl("/api/list")).toBe("https://drive.example.com/api/list")
    expect(config.headers()).toEqual({
      Authorization: `Basic ${btoa("ada:pw")}`,
    })
  })

  it("sends no Authorization header without credentials", async () => {
    const { controller } = setup(null)
    await controller.mount(
      document.createElement("div"),
      "https://drive.example.com"
    )
    expect(getApiConfig().headers()).toEqual({})
    expect(controller.getState().credentials).toBeNull()
  })

  it("uses credentials the moment they change", async () => {
    const { controller } = setup(null)
    await controller.mount(
      document.createElement("div"),
      "https://drive.example.com"
    )
    await controller.persist({ username: "bob", password: "x" })
    expect(getApiConfig().headers().Authorization).toBe(
      `Basic ${btoa("bob:x")}`
    )
  })
})

describe("mount / reload state machine", () => {
  it("renders once and ignores the same target and address again", async () => {
    const { controller, view } = setup()
    const target = document.createElement("div")
    await controller.mount(target, "https://a.example.com")
    await controller.mount(target, "https://a.example.com")
    await controller.mount(target, "https://a.example.com/")
    expect(view.render).toHaveBeenCalledTimes(1)
  })

  it("tears down and rebuilds for another address or another target", async () => {
    const { controller, view, unmounts } = setup()
    const target = document.createElement("div")
    await controller.mount(target, "https://a.example.com")
    await controller.mount(target, "https://b.example.com")
    expect(unmounts[0]).toHaveBeenCalledTimes(1)
    expect(view.render).toHaveBeenCalledTimes(2)
    expect(getApiConfig().baseUrl).toBe("https://b.example.com")
    await controller.mount(
      document.createElement("div"),
      "https://b.example.com"
    )
    expect(unmounts[1]).toHaveBeenCalledTimes(1)
    expect(view.render).toHaveBeenCalledTimes(3)
  })

  it("chrome.storage overwrites the credentials on every mount, including nothing", async () => {
    const { controller, setStored } = setup({ username: "ada", password: "pw" })
    const target = document.createElement("div")
    await controller.mount(target, "https://a.example.com")
    await controller.persist({ username: "typed", password: "locally" })
    setStored(null)
    await controller.mount(target, "https://b.example.com")
    expect(controller.getState().credentials).toBeNull()
  })

  it("shows an error instead of the app for an unusable address", async () => {
    const { controller, view } = setup()
    const target = document.createElement("div")
    await controller.mount(target, "not a url")
    expect(view.render).not.toHaveBeenCalled()
    expect(target.textContent).toBe("invalid")
  })

  it("reload re-reads credentials, bumps the epoch and does not rebuild", async () => {
    const { controller, view, store, setStored } = setup()
    await controller.mount(
      document.createElement("div"),
      "https://a.example.com"
    )
    const listener = vi.fn()
    controller.subscribe(listener)
    setStored({ username: "ada", password: "changed" })
    await controller.reload()
    expect(store.read).toHaveBeenCalledTimes(2)
    expect(controller.getState()).toMatchObject({
      epoch: 1,
      credentials: { password: "changed" },
    })
    expect(getApiConfig().headers().Authorization).toBe(
      `Basic ${btoa("ada:changed")}`
    )
    expect(listener).toHaveBeenCalled()
    expect(view.render).toHaveBeenCalledTimes(1)
  })

  it("credentials saved elsewhere apply at once and refetch", async () => {
    const { controller, setStored } = setup()
    await controller.mount(
      document.createElement("div"),
      "https://a.example.com"
    )
    setStored({ username: "ada", password: "from-settings" })
    await controller.credentialsChanged()
    expect(controller.getState()).toMatchObject({
      epoch: 1,
      credentials: { password: "from-settings" },
    })
    expect(getApiConfig().headers().Authorization).toBe(
      `Basic ${btoa("ada:from-settings")}`
    )
  })

  it("a storage change to the credentials already in use does not refetch", async () => {
    const { controller, store } = setup()
    await controller.credentialsChanged()
    expect(store.read).not.toHaveBeenCalled()
    await controller.mount(
      document.createElement("div"),
      "https://a.example.com"
    )
    await controller.persist({ username: "ada", password: "new" })
    await controller.credentialsChanged()
    expect(controller.getState().epoch).toBe(0)
  })

  it("reload before any mount does nothing", async () => {
    const { controller, store } = setup()
    await controller.reload()
    expect(store.read).not.toHaveBeenCalled()
    expect(controller.getState().epoch).toBe(0)
  })

  it("an older mount that finishes late does not render", async () => {
    const { controller, store, view } = setup()
    let release: (value: Credentials | null) => void = () => undefined
    vi.mocked(store.read).mockImplementationOnce(
      () => new Promise((resolve) => (release = resolve))
    )
    const target = document.createElement("div")
    const slow = controller.mount(target, "https://slow.example.com")
    await controller.mount(target, "https://fast.example.com")
    release({ username: "x", password: "y" })
    await slow
    expect(view.render).toHaveBeenCalledTimes(1)
    expect(getApiConfig().baseUrl).toBe("https://fast.example.com")
  })
})

describe("signing in and out", () => {
  it("persist saves to chrome.storage, signOut forgets everywhere", async () => {
    const { controller, store } = setup(null)
    await controller.mount(
      document.createElement("div"),
      "https://a.example.com"
    )
    await controller.persist({ username: "ada", password: "pw" })
    expect(store.write).toHaveBeenCalledWith({
      username: "ada",
      password: "pw",
    })
    expect(controller.getState().credentials).toEqual({
      username: "ada",
      password: "pw",
    })
    await controller.signOut()
    expect(store.clear).toHaveBeenCalled()
    expect(controller.getState().credentials).toBeNull()
    expect(getApiConfig().headers()).toEqual({})
  })
})
