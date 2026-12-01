import { waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { item, mockApi, renderApp } from "@/test/app-harness"

import { validateFilesSearch } from "./router"

afterEach(() => {
  vi.unstubAllGlobals()
})

function leaf(router: ReturnType<typeof renderApp>["router"]) {
  return router.state.matches[router.state.matches.length - 1]
}

describe("routing", () => {
  it("sends / to the files root", async () => {
    mockApi({ list: { "": [] } })
    const { router } = renderApp("/")
    await waitFor(() => expect(router.state.location.pathname).toBe("/files"))
    expect(leaf(router).routeId).toBe("/_app/files/$")
  })

  it("decodes nested folder paths into the splat", async () => {
    mockApi({ list: { "照片/a b": [item("照片/a b/x.jpg")] } })
    const { router } = renderApp("/files/%E7%85%A7%E7%89%87/a%20b")
    await waitFor(() => expect(leaf(router).routeId).toBe("/_app/files/$"))
    expect((leaf(router).params as { _splat?: string })._splat).toBe("照片/a b")
  })

  it("redirects signed-out visitors to /login and remembers where they were going", async () => {
    mockApi({ me: null })
    const { router } = renderApp("/files/Photos")
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"))
    expect(router.state.location.search).toEqual({ redirect: "/files/Photos" })
  })

  it("keeps signed-in owners away from the login page", async () => {
    mockApi({ list: { "": [] } })
    const { router } = renderApp("/login?redirect=%2Fsettings")
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/settings")
    )
  })

  it("validates files search params", () => {
    expect(
      validateFilesSearch({ view: "list", q: "", preview: "a.jpg" })
    ).toEqual({
      view: "list",
      q: undefined,
      preview: "a.jpg",
    })
    expect(validateFilesSearch({ view: "cards" })).toEqual({
      view: undefined,
      q: undefined,
      preview: undefined,
    })
  })
})
