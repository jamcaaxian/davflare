import { render } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { LightboxBoundary } from "./LightboxBoundary"

const reloadIntoNewBuild = vi.hoisted(() => vi.fn(() => true))
const toastError = vi.hoisted(() => vi.fn())

vi.mock("@/lib/stale-build", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/stale-build")>()),
  reloadIntoNewBuild,
}))
vi.mock("sonner", () => ({ toast: { error: toastError } }))

function Boom({ error }: { error: Error }): never {
  throw error
}

describe("LightboxBoundary", () => {
  afterEach(() => vi.clearAllMocks())

  it("reloads into the new build when the viewer's chunk is gone", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    const onError = vi.fn()
    const { container } = render(
      <LightboxBoundary onError={onError}>
        <Boom
          error={
            new TypeError(
              "Failed to fetch dynamically imported module: /assets/Lightbox-old.js"
            )
          }
        />
      </LightboxBoundary>
    )
    expect(reloadIntoNewBuild).toHaveBeenCalledTimes(1)
    expect(onError).not.toHaveBeenCalled()
    expect(container.innerHTML).toBe("")
  })

  it("closes the viewer with a toast on any other error, leaving the page up", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    const onError = vi.fn()
    render(
      <div>
        <p>page</p>
        <LightboxBoundary onError={onError}>
          <Boom error={new Error("decoder exploded")} />
        </LightboxBoundary>
      </div>
    )
    expect(reloadIntoNewBuild).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(toastError).toHaveBeenCalledTimes(1)
  })
})
