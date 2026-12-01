import { describe, expect, it, vi } from "vitest"

import { watchStoredCredentials, type ChromeLike } from "./chrome"

type Listener = (
  changes: Record<string, { newValue?: unknown }>,
  area: string
) => void

function fakeChrome() {
  const listeners = new Set<Listener>()
  const chromeApi = {
    storage: {
      local: { get: vi.fn(), set: vi.fn(), remove: vi.fn() },
      onChanged: {
        addListener: (listener: Listener) => void listeners.add(listener),
        removeListener: (listener: Listener) => void listeners.delete(listener),
      },
    },
  } as unknown as ChromeLike
  const fire = (
    changes: Record<string, { newValue?: unknown }>,
    area: string
  ) => listeners.forEach((listener) => listener(changes, area))
  return { chromeApi, fire, listeners }
}

describe("watchStoredCredentials", () => {
  it("reports changes to the saved username or password in local storage only", () => {
    const { chromeApi, fire } = fakeChrome()
    const onChange = vi.fn()
    watchStoredCredentials(onChange, chromeApi)
    fire({ davPassword: { newValue: "x" } }, "local")
    fire({ davUsername: { newValue: "ada" } }, "local")
    fire({ instanceUrl: { newValue: "https://a.example.com" } }, "sync")
    fire({ davPassword: { newValue: "y" } }, "sync")
    fire({ driveTheme: { newValue: "dark" } }, "local")
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  it("stops listening when unsubscribed, and is a no-op without chrome.storage", () => {
    const { chromeApi, listeners } = fakeChrome()
    const stop = watchStoredCredentials(vi.fn(), chromeApi)
    expect(listeners.size).toBe(1)
    stop()
    expect(listeners.size).toBe(0)
    expect(() => watchStoredCredentials(vi.fn(), undefined)()).not.toThrow()
  })
})
