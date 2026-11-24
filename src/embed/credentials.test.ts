import { describe, expect, it } from "vitest"

import { chromeCredentialStore, type ChromeLike } from "./chrome"
import {
  basicAuthHeader,
  credentialsToExtRecord,
  extRecordToCredentials,
  instanceOrigin,
} from "./credentials"

describe("credential mapping", () => {
  it("maps a chrome.storage record to credentials", () => {
    expect(
      extRecordToCredentials({ davUsername: "ada", davPassword: "pw" })
    ).toEqual({ username: "ada", password: "pw" })
  })

  it("treats a missing, empty or non-string field as signed out", () => {
    expect(extRecordToCredentials(undefined)).toBeNull()
    expect(extRecordToCredentials({})).toBeNull()
    expect(extRecordToCredentials({ davUsername: "ada" })).toBeNull()
    expect(
      extRecordToCredentials({ davUsername: "", davPassword: "pw" })
    ).toBeNull()
    expect(
      extRecordToCredentials({
        davUsername: "ada",
        davPassword: 5 as unknown as string,
      })
    ).toBeNull()
  })

  it("maps credentials back, and nothing to an empty record", () => {
    expect(credentialsToExtRecord({ username: "ada", password: "pw" })).toEqual(
      { davUsername: "ada", davPassword: "pw" }
    )
    expect(credentialsToExtRecord(null)).toEqual({})
  })

  it("builds a UTF-8 safe Basic header", () => {
    expect(
      basicAuthHeader({ username: "admin", password: "test-password" })
    ).toBe("Basic YWRtaW46dGVzdC1wYXNzd29yZA==")
    const header = basicAuthHeader({ username: "ada", password: "密码é" })
    const decoded = new TextDecoder().decode(
      Uint8Array.from(atob(header.slice(6)), (c) => c.charCodeAt(0))
    )
    expect(decoded).toBe("ada:密码é")
  })

  it("accepts only http(s) instance URLs", () => {
    expect(instanceOrigin("https://drive.example.com/some/path")).toBe(
      "https://drive.example.com"
    )
    expect(instanceOrigin("http://127.0.0.1:8799")).toBe(
      "http://127.0.0.1:8799"
    )
    expect(instanceOrigin("javascript:alert(1)")).toBeNull()
    expect(instanceOrigin("nonsense")).toBeNull()
    expect(instanceOrigin("")).toBeNull()
  })
})

describe("chromeCredentialStore", () => {
  function fakeChrome() {
    const data: Record<string, unknown> = {}
    const chromeApi: ChromeLike = {
      storage: {
        local: {
          get: async (keys) =>
            Object.fromEntries(
              [keys]
                .flat()
                .filter((k) => k in data)
                .map((k) => [k, data[k]])
            ),
          set: async (items) => void Object.assign(data, items),
          remove: async (keys) =>
            void [keys].flat().forEach((k) => delete data[k]),
        },
      },
    }
    return { chromeApi, data }
  }

  it("reads, writes and clears davUsername/davPassword", async () => {
    const { chromeApi, data } = fakeChrome()
    const store = chromeCredentialStore(chromeApi)
    expect(await store.read()).toBeNull()
    await store.write({ username: "ada", password: "pw" })
    expect(data).toEqual({ davUsername: "ada", davPassword: "pw" })
    expect(await store.read()).toEqual({ username: "ada", password: "pw" })
    await store.clear()
    expect(await store.read()).toBeNull()
  })

  it("is signed out without chrome.storage", async () => {
    const store = chromeCredentialStore(undefined)
    expect(await store.read()).toBeNull()
    await expect(
      store.write({ username: "a", password: "b" })
    ).resolves.toBeUndefined()
  })
})
