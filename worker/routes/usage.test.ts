import { describe, expect, it } from "vitest"
import type { UsageResponse } from "@shared/api/usage"
import { R2_KEYS } from "@shared/constants"
import {
  bucket,
  call,
  createToken,
  ownerBasic,
  putDir,
  putFile,
  useFreshState,
} from "../test/helpers"

describe("GET /api/usage", () => {
  useFreshState()

  it("counts user objects (not markers) and the internal tree, then serves the cached copy", async () => {
    await putDir("docs")
    await putFile("docs/a.txt", "12345")
    await putFile("b.bin", new Uint8Array(10))
    await bucket().put(
      `${R2_KEYS.thumbnailsV1}${"c".repeat(40)}.png`,
      new Uint8Array(3)
    )
    const res = await call("/api/usage", {
      headers: { Authorization: ownerBasic() },
    })
    expect(res.status).toBe(200)
    const usage = (await res.json()) as UsageResponse
    expect(usage).toMatchObject({
      objects: 2,
      bytes: 15,
      internalObjects: 1,
      internalBytes: 3,
    })

    await putFile("later.txt", "x")
    const cached = (await (
      await call("/api/usage", { headers: { Authorization: ownerBasic() } })
    ).json()) as UsageResponse
    expect(cached.objects).toBe(2)
    const fresh = (await (
      await call("/api/usage?refresh=1", {
        headers: { Authorization: ownerBasic() },
      })
    ).json()) as UsageResponse
    expect(fresh.objects).toBe(3)
  })

  it("is owner only", async () => {
    const { key } = await createToken({ name: "t" })
    expect(
      (
        await call("/api/usage", {
          headers: { Authorization: `Bearer ${key}` },
        })
      ).status
    ).toBe(401)
  })
})
