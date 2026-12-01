import { describe, expect, it } from "vitest"
import { R2_KEYS } from "@shared/constants"
import {
  bucket,
  call,
  createToken,
  login,
  ORIGIN,
  ownerBasic,
  useFreshState,
} from "../test/helpers"

const owner = { Authorization: ownerBasic() }

describe("/api/config", () => {
  useFreshState()

  it("GET returns flags plus env info; anonymous and tokens get 401", async () => {
    expect((await call("/api/config")).status).toBe(401)
    const { key } = await createToken({ name: "t" })
    expect(
      (
        await call("/api/config", {
          headers: { Authorization: `Bearer ${key}` },
        })
      ).status
    ).toBe(401)
    const res = await call("/api/config", { headers: owner })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      username: "admin",
      publicRead: false,
      sitesHost: "sites.test",
      trashRetentionDays: 30,
      webdav: true,
      mcp: true,
      apiKey: true,
      sites: true,
      imageHost: true,
    })
  })

  it("GET reflects persisted flags and falls back on non-booleans", async () => {
    await bucket().put(
      R2_KEYS.config,
      JSON.stringify({ webdav: false, mcp: "not-boolean" })
    )
    const body = (await (
      await call("/api/config", { headers: owner })
    ).json()) as Record<string, unknown>
    expect(body.webdav).toBe(false)
    expect(body.mcp).toBe(true)
  })

  it("PATCH: owner ok, any API key 403, anonymous 401", async () => {
    expect(
      (
        await call("/api/config", {
          method: "PATCH",
          json: { mcp: false },
          headers: owner,
        })
      ).status
    ).toBe(200)
    const byKey = await call("/api/config", {
      method: "PATCH",
      json: { mcp: false },
      headers: { "X-Api-Key": "fd_whatever" },
    })
    expect(byKey.status).toBe(403)
    expect(await byKey.text()).toBe("API keys cannot change feature flags")
    expect(
      (await call("/api/config", { method: "PATCH", json: { mcp: false } }))
        .status
    ).toBe(401)
  })

  it("PATCH validates with the legacy messages", async () => {
    const badJson = await call("/api/config", {
      method: "PATCH",
      body: "{nope",
      headers: owner,
    })
    expect(badJson.status).toBe(400)
    expect(await badJson.text()).toBe("Bad Request")
    for (const [payload, error] of [
      ["[]", "body must be an object"],
      [JSON.stringify({ mcp: "yes" }), "mcp must be a boolean"],
      [JSON.stringify({ unrelated: 1 }), "no flags to update"],
    ] as const) {
      const res = await call("/api/config", {
        method: "PATCH",
        body: payload,
        headers: owner,
      })
      expect(res.status).toBe(400)
      expect(await res.text()).toBe(error)
    }
  })

  it("PATCH persists only the submitted flags; PUT is an alias; the change is visible immediately", async () => {
    await bucket().put(R2_KEYS.config, JSON.stringify({ sites: false }))
    const patched = (await (
      await call("/api/config", {
        method: "PATCH",
        json: { mcp: false },
        headers: owner,
      })
    ).json()) as Record<string, unknown>
    expect(patched).toMatchObject({ sites: false, mcp: false })
    expect(await (await bucket().get(R2_KEYS.config))!.json()).toEqual({
      webdav: true,
      mcp: false,
      apiKey: true,
      sites: false,
      imageHost: true,
    })
    const viaPut = (await (
      await call("/api/config", {
        method: "PUT",
        json: { mcp: true },
        headers: owner,
      })
    ).json()) as Record<string, unknown>
    expect(viaPut.mcp).toBe(true)
    expect(
      (
        (await (
          await call("/api/config", { headers: owner })
        ).json()) as Record<string, unknown>
      ).mcp
    ).toBe(true)
  })

  it("accepts the web session for reads and writes", async () => {
    const cookie = await login()
    expect((await call("/api/config", { cookie })).status).toBe(200)
    expect(
      (
        await call("/api/config", {
          method: "PATCH",
          json: { sites: false },
          cookie,
          headers: { Origin: ORIGIN },
        })
      ).status
    ).toBe(200)
  })
})
