import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { MeResponse } from "@shared/api"

import "@/app/i18n"
import "@/features/registry"
import "@/app/shell/builtin-commands"

import { configureApi } from "@/lib/api/client"
import { routeFetch } from "@/test/render-providers"

import type { CredentialStore } from "./chrome"
import { createDriveController, type DriveView } from "./controller"
import type { Credentials } from "./credentials"
import { EmbedApp } from "./EmbedApp"

const ME: MeResponse = { username: "ada", via: "basic" } as MeResponse
const RIGHT = `Basic ${btoa("ada:right")}`

async function mountDrive(initial: Credentials | null = null) {
  let stored = initial
  const store: CredentialStore = {
    read: vi.fn(async () => stored),
    write: vi.fn(async (credentials) => void (stored = credentials)),
    clear: vi.fn(async () => void (stored = null)),
  }
  const view: DriveView = {
    render(target, controller) {
      const { unmount } = render(<EmbedApp controller={controller} />, {
        container: target,
      })
      return unmount
    },
    renderInvalid() {},
  }
  const controller = createDriveController({ store, view })
  const target = document.body.appendChild(document.createElement("div"))
  await controller.mount(target, "https://drive.example.com")
  return { controller, store }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  configureApi({ mode: "web", baseUrl: "", headers: () => ({}) })
})

describe("embedded drive sign-in", () => {
  it("keeps the form and says why when the password is refused", async () => {
    const api = routeFetch({
      "GET /api/auth/me": (call) =>
        call.headers.get("Authorization") === RIGHT
          ? { json: ME }
          : { status: 401, json: { error: "unauthorized" } },
    })
    const { controller, store } = await mountDrive()
    const user = userEvent.setup()

    await user.type(await screen.findByLabelText("Username"), "ada")
    await user.type(screen.getByLabelText("Password"), "wrong")
    await user.click(screen.getByRole("button", { name: /Sign in/ }))

    expect(
      await screen.findByText("That username and password don't match.")
    ).toBeInTheDocument()
    expect(screen.getByLabelText("Username")).toHaveValue("ada")
    expect(store.write).not.toHaveBeenCalled()
    expect(controller.getState().credentials).toBeNull()
    expect(
      api.find("GET", "/api/auth/me").at(-1)?.headers.get("Authorization")
    ).toBe(`Basic ${btoa("ada:wrong")}`)
  })

  it("saves the credentials once the instance accepts them", async () => {
    routeFetch({
      "GET /api/auth/me": (call) =>
        call.headers.get("Authorization") === RIGHT
          ? { json: ME }
          : { status: 401, json: { error: "unauthorized" } },
    })
    const { controller, store } = await mountDrive()
    const user = userEvent.setup()

    await user.type(await screen.findByLabelText("Username"), " ada ")
    await user.type(screen.getByLabelText("Password"), "right")
    await user.click(screen.getByRole("button", { name: /Sign in/ }))

    await waitFor(() =>
      expect(store.write).toHaveBeenCalledWith({
        username: "ada",
        password: "right",
      })
    )
    expect(controller.getState().credentials).toEqual({
      username: "ada",
      password: "right",
    })
    await waitFor(() =>
      expect(
        screen.queryByText("Sign in to your drive")
      ).not.toBeInTheDocument()
    )
  })

  it("a wrong password saved in the extension's settings shows the sign-in, not 'session expired'", async () => {
    routeFetch({
      "GET /api/auth/me": (call) =>
        call.headers.get("Authorization") === RIGHT
          ? { json: ME }
          : { status: 401, json: { error: "unauthorized" } },
      "GET /api/config": { json: {} },
      "GET /api/list": (call) =>
        call.headers.get("Authorization") === RIGHT
          ? { json: { items: [] } }
          : { status: 401, json: { error: "unauthorized" } },
    })
    const { controller, store } = await mountDrive({
      username: "ada",
      password: "right",
    })
    await waitFor(() =>
      expect(
        screen.queryByText("Sign in to your drive")
      ).not.toBeInTheDocument()
    )
    await store.write({ username: "ada", password: "typo" })
    await controller.credentialsChanged()

    expect(
      await screen.findByText("That username and password don't match.")
    ).toBeInTheDocument()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.queryByText(/session expired/i)).not.toBeInTheDocument()
  })

  it("signs in again after the saved password was refused", async () => {
    routeFetch({
      "GET /api/auth/me": (call) =>
        call.headers.get("Authorization") === RIGHT
          ? { json: ME }
          : { status: 401, json: { error: "unauthorized" } },
    })
    const { store } = await mountDrive({ username: "ada", password: "old" })
    const user = userEvent.setup()

    expect(
      await screen.findByText("That username and password don't match.")
    ).toBeInTheDocument()
    await user.type(screen.getByLabelText("Password"), "right")
    await user.click(screen.getByRole("button", { name: /Sign in/ }))

    await waitFor(() =>
      expect(store.write).toHaveBeenCalledWith({
        username: "ada",
        password: "right",
      })
    )
    await waitFor(() =>
      expect(
        screen.queryByText("Sign in to your drive")
      ).not.toBeInTheDocument()
    )
  })
})
