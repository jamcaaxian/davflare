import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { call, useFreshState } from "./helpers"

describe("test harness", () => {
  useFreshState()

  it("writes in one test", async () => {
    await env.BUCKET.put("leak-probe.txt", "x")
    expect(await env.BUCKET.head("leak-probe.txt")).not.toBeNull()
  })

  it("starts every test with an empty bucket", async () => {
    expect(await env.BUCKET.head("leak-probe.txt")).toBeNull()
  })

  it("dispatches through the worker entry", async () => {
    expect((await call("/api/health")).status).toBe(200)
    const unknown = await call("/api/nope", {
      headers: { Accept: "application/json" },
    })
    expect(unknown.status).toBe(404)
    expect(await unknown.json()).toEqual({
      error: { code: "not_found", message: "Not Found" },
    })
  })

  it("has the rate limiter bindings", () => {
    expect(typeof env.AUTH_LIMITER?.limit).toBe("function")
    expect(typeof env.PUBLIC_LIMITER?.limit).toBe("function")
  })
})
