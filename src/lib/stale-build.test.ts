import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  isStaleBuildError,
  reloadIntoNewBuild,
  resetStaleBuild,
} from "./stale-build"

describe("stale build recovery", () => {
  const reload = vi.fn()
  beforeEach(() => {
    window.sessionStorage.clear()
    resetStaleBuild(reload)
  })
  afterEach(() => reload.mockReset())

  it("recognises chunk load failures from every engine", () => {
    for (const message of [
      "Failed to fetch dynamically imported module: https://d.test/assets/Lightbox-old.js",
      "error loading dynamically imported module: https://d.test/assets/x.js",
      "Importing a module script failed.",
      "Unable to preload CSS for /assets/a.css",
      'Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html"',
    ]) {
      expect(isStaleBuildError(new TypeError(message))).toBe(true)
    }
    expect(
      isStaleBuildError(new Error("Cannot read properties of undefined"))
    ).toBe(false)
    expect(isStaleBuildError(null)).toBe(false)
  })

  it("reloads once, then refuses to loop within 30 seconds", () => {
    expect(reloadIntoNewBuild(1_000_000)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
    // Same page life: already reloading.
    expect(reloadIntoNewBuild(1_000_001)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
    // The reloaded page hits the same failure right away: show the error instead.
    resetStaleBuild(reload)
    expect(reloadIntoNewBuild(1_010_000)).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)
    // Much later (another deploy): reload again.
    expect(reloadIntoNewBuild(1_100_000)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(2)
  })
})
