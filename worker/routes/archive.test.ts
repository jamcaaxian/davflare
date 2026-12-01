import { unzipSync } from "fflate"
import { describe, expect, it } from "vitest"
import {
  call,
  createToken,
  ownerBasic,
  putDir,
  putFile,
  useFreshState,
} from "../test/helpers"

async function unzipResponse(
  res: Response
): Promise<Record<string, Uint8Array>> {
  expect(res.status).toBe(200)
  expect(res.headers.get("Content-Type")).toBe("application/zip")
  const data = new Uint8Array(await res.arrayBuffer())
  expect(Number(res.headers.get("Content-Length"))).toBe(data.byteLength)
  return unzipSync(data)
}

const text = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes)

describe("/api/archive", () => {
  useFreshState()

  async function seedAlbum() {
    await putDir("相册")
    await putFile("相册/a.jpg", "A")
    await putFile("相册/sub/b.jpg", "B")
    await putDir("相册/empty")
    await putFile("other.txt", "O")
  }

  it("zips a folder relative to itself as <folder>.zip", async () => {
    await seedAlbum()
    const res = await call(`/api/archive?path=${encodeURIComponent("相册/")}`, {
      headers: { Authorization: ownerBasic() },
    })
    expect(res.headers.get("Content-Disposition")).toContain(
      "filename*=UTF-8''%E7%9B%B8%E5%86%8C.zip"
    )
    const files = await unzipResponse(res)
    expect(Object.keys(files).sort()).toEqual(["a.jpg", "empty/", "sub/b.jpg"])
    expect(text(files["sub/b.jpg"])).toBe("B")
  })

  it("zips one file under its full key", async () => {
    await seedAlbum()
    const files = await unzipResponse(
      await call("/api/archive?path=other.txt", {
        headers: { Authorization: ownerBasic() },
      })
    )
    expect(Object.keys(files)).toEqual(["other.txt"])
  })

  it("packs a JSON multi-selection with and without base", async () => {
    await seedAlbum()
    const withBase = await call("/api/archive", {
      method: "POST",
      json: { keys: ["相册/a.jpg", "相册/sub"], base: "相册/" },
      headers: { Authorization: ownerBasic() },
    })
    expect(withBase.headers.get("Content-Disposition")).toContain(
      "%E7%9B%B8%E5%86%8C.zip"
    )
    expect(Object.keys(await unzipResponse(withBase)).sort()).toEqual([
      "a.jpg",
      "sub/b.jpg",
    ])

    const withoutBase = await call("/api/archive", {
      method: "POST",
      json: { keys: ["相册/a.jpg", "missing.txt"] },
      headers: { Authorization: ownerBasic() },
    })
    expect(withoutBase.headers.get("Content-Disposition")).toContain(
      'filename="archive.zip"'
    )
    expect(Object.keys(await unzipResponse(withoutBase))).toEqual([
      "相册/a.jpg",
    ])
  })

  it("accepts a urlencoded form so browsers can stream the download natively", async () => {
    await seedAlbum()
    const body = new URLSearchParams({
      keys: JSON.stringify(["相册/a.jpg", "other.txt"]),
      base: "",
    })
    const res = await call("/api/archive", {
      method: "POST",
      body,
      headers: { Authorization: ownerBasic() },
    })
    expect(Object.keys(await unzipResponse(res)).sort()).toEqual([
      "other.txt",
      "相册/a.jpg",
    ])
  })

  it("validates input and authentication", async () => {
    await seedAlbum()
    const auth = { Authorization: ownerBasic() }
    expect(
      (await call("/api/archive", { method: "POST", json: { keys: [] } }))
        .status
    ).toBe(401)
    expect((await call("/api/archive?path=相册")).status).toBe(401)
    expect(
      (
        await call("/api/archive", {
          method: "POST",
          json: { keys: [] },
          headers: auth,
        })
      ).status
    ).toBe(400)
    expect(
      (
        await call("/api/archive", {
          method: "POST",
          json: { keys: [1] },
          headers: auth,
        })
      ).status
    ).toBe(400)
    expect(
      (
        await call("/api/archive", {
          method: "POST",
          body: "{nope",
          headers: { ...auth, "Content-Type": "application/json" },
        })
      ).status
    ).toBe(400)
    for (const key of [
      "_$flaredrive$/config.json",
      "_$flaredrive$",
      "a/_$flaredrive$/x",
    ]) {
      const res = await call("/api/archive", {
        method: "POST",
        json: { keys: [key] },
        headers: auth,
      })
      expect(res.status).toBe(400)
      expect(await res.text()).toBe("禁止访问内部目录")
    }
    expect(
      (
        await call("/api/archive", {
          method: "POST",
          json: { keys: ["other.txt"], base: 3 },
          headers: auth,
        })
      ).status
    ).toBe(400)
    expect((await call("/api/archive?path=", { headers: auth })).status).toBe(
      400
    )
    expect(
      (await call("/api/archive?path=nothing-here", { headers: auth })).status
    ).toBe(404)
  })

  it("keeps rooted tokens inside their root", async () => {
    await seedAlbum()
    const { key } = await createToken({ name: "album", root: "相册" })
    const bearer = { Authorization: `Bearer ${key}` }
    expect(
      (
        await call(`/api/archive?path=${encodeURIComponent("相册/sub")}`, {
          headers: bearer,
        })
      ).status
    ).toBe(200)
    expect(
      (await call("/api/archive?path=other.txt", { headers: bearer })).status
    ).toBe(403)
    expect(
      (
        await call("/api/archive", {
          method: "POST",
          json: { keys: ["other.txt"] },
          headers: bearer,
        })
      ).status
    ).toBe(403)
  })
})
