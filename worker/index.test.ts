import { SELF } from "cloudflare:test"
import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"

describe("worker harness", () => {
  it("serves health and has an R2 binding", async () => {
    const res = await SELF.fetch("https://drive.test/api/health")
    expect(res.status).toBe(200)
    await env.BUCKET.put("probe.txt", "hi")
    expect(await (await env.BUCKET.get("probe.txt"))?.text()).toBe("hi")
  })
})
