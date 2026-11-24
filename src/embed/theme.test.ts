import { afterEach, describe, expect, it } from "vitest"

import { usePrefs } from "@/lib/prefs"

import type { ChromeLike } from "./chrome"
import { syncThemeWithExtension, THEME_KEY } from "./theme"

function fakeChrome(initial: Record<string, unknown>) {
  const data = { ...initial }
  const listeners: Array<
    (changes: Record<string, { newValue?: unknown }>, area: string) => void
  > = []
  const chromeApi: ChromeLike = {
    storage: {
      local: {
        get: async (key) => ({ [key as string]: data[key as string] }),
        set: async (items) => void Object.assign(data, items),
        remove: async () => undefined,
      },
      onChanged: {
        addListener: (listener) => void listeners.push(listener),
        removeListener: (listener) =>
          void listeners.splice(listeners.indexOf(listener), 1),
      },
    },
  }
  return { chromeApi, data, listeners }
}

afterEach(() => usePrefs.getState().setTheme("system"))

describe("theme sync with the extension", () => {
  it("follows the stored preference and later changes", async () => {
    const { chromeApi, listeners } = fakeChrome({ [THEME_KEY]: "dark" })
    const stop = syncThemeWithExtension(chromeApi)
    await Promise.resolve()
    await Promise.resolve()
    expect(usePrefs.getState().theme).toBe("dark")
    listeners[0]({ [THEME_KEY]: { newValue: "light" } }, "local")
    expect(usePrefs.getState().theme).toBe("light")
    listeners[0]({ [THEME_KEY]: { newValue: "bogus" } }, "local")
    expect(usePrefs.getState().theme).toBe("light")
    stop()
    expect(listeners).toHaveLength(0)
  })

  it("writes a theme picked in the drive back to the extension", async () => {
    const { chromeApi, data } = fakeChrome({})
    const stop = syncThemeWithExtension(chromeApi)
    usePrefs.getState().setTheme("dark")
    expect(data[THEME_KEY]).toBe("dark")
    stop()
  })
})
