import { describe, expect, it } from "vitest"
import type { ListResponse } from "@shared/api/files"
import type { PhotoItem, PhotosResponse } from "@shared/api/photos"
import { unquoteEtag } from "@shared/api/thumbs"
import { R2_KEYS } from "@shared/constants"
import {
  bucket,
  call,
  createToken,
  login,
  ORIGIN,
  ownerBasic,
  putDir,
  putFile,
  useFreshState,
} from "../test/helpers"
import { photoIndexKey } from "../services/photos/index-file"

const owner = { Authorization: ownerBasic() }

async function seedPhoto(
  key: string,
  type = "image/jpeg",
  body = key
): Promise<string> {
  const object = await putFile(key, body, {
    httpMetadata: { contentType: type },
  })
  return unquoteEtag(object!.httpEtag)
}

async function allPhotos(
  query = "",
  headers: Record<string, string> = owner
): Promise<{ items: PhotoItem[]; pages: number }> {
  const items: PhotoItem[] = []
  let cursor: string | undefined
  let pages = 0
  do {
    const sep = query ? "&" : "?"
    const res = await call(
      `/api/photos${query}${cursor ? `${sep}cursor=${encodeURIComponent(cursor)}` : ""}`,
      { headers }
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as PhotosResponse
    items.push(...body.items)
    cursor = body.nextCursor
    pages++
    if (pages > 50) throw new Error("runaway pagination")
  } while (cursor)
  return { items, pages }
}

function meta(
  dir: string,
  entries: Record<string, unknown>,
  headers: Record<string, string> = owner
) {
  return call("/api/photos/meta", {
    method: "POST",
    json: { dir, entries },
    headers,
  })
}

describe("GET /api/photos", () => {
  useFreshState()

  it("keeps photos and videos only, skipping markers, other files, the internal tree and sites/", async () => {
    await putDir("Photos")
    await seedPhoto("Photos/a.jpg")
    await seedPhoto("Photos/raw.dng", "application/octet-stream") // by extension
    await seedPhoto("Photos/clip.mov", "video/quicktime")
    await seedPhoto("Photos/noext", "image/png") // by content type
    await seedPhoto("Photos/logo.svg", "image/svg+xml")
    await putFile("Photos/notes.txt", "x")
    await seedPhoto(`${R2_KEYS.thumbsV2}abc/grid.webp`, "image/webp")
    await seedPhoto("sites/blog/cover.jpg")
    await seedPhoto("zebra.jpg")

    const { items } = await allPhotos()
    expect(items.map((item) => item.key).sort()).toEqual(
      [
        "Photos/a.jpg",
        "Photos/clip.mov",
        "Photos/noext",
        "Photos/raw.dng",
        "zebra.jpg",
      ].sort()
    )
    const clip = items.find((item) => item.key === "Photos/clip.mov")!
    expect(clip.contentType).toBe("video/quicktime")
    expect(clip.etag.startsWith('"')).toBe(true)

    // An explicit prefix inside sites/ is honoured.
    const { items: site } = await allPhotos("?prefix=sites/blog/")
    expect(site.map((item) => item.key)).toEqual(["sites/blog/cover.jpg"])
  })

  it("pages through everything and jumps over the internal tree", async () => {
    for (let i = 0; i < 6; i++) await seedPhoto(`A/${i}.jpg`)
    for (let i = 0; i < 40; i++)
      await putFile(`${R2_KEYS.trash}t${i}.json`, "{}")
    for (let i = 0; i < 6; i++) await seedPhoto(`b/${i}.jpg`)
    const { items, pages } = await allPhotos("?limit=4")
    expect(items).toHaveLength(12)
    // 6 + 6 media at 4 per page plus one jump: far fewer requests than the 52 objects / 4.
    expect(pages).toBeLessThanOrEqual(6)
  })

  it("validates the limit and the prefix", async () => {
    expect((await call("/api/photos?limit=0", { headers: owner })).status).toBe(
      400
    )
    expect(
      (await call("/api/photos?limit=1001", { headers: owner })).status
    ).toBe(400)
    expect(
      (await call("/api/photos?prefix=_$flaredrive$/", { headers: owner }))
        .status
    ).toBe(400)
    expect(
      (await call("/api/photos?cursor=zzz", { headers: owner })).status
    ).toBe(400)
    expect((await call("/api/photos")).status).toBe(401)
  })

  it("confines tokens to their root", async () => {
    await seedPhoto("Photos/in.jpg")
    await seedPhoto("Other/out.jpg")
    const { key } = await createToken({
      name: "p",
      scopes: ["api"],
      root: "Photos",
    })
    const bearer = { Authorization: `Bearer ${key}` }
    const { items } = await allPhotos("", bearer)
    expect(items.map((item) => item.key)).toEqual(["Photos/in.jpg"])
    expect(
      (await call("/api/photos?prefix=Other/", { headers: bearer })).status
    ).toBe(403)
  })
})

describe("POST /api/photos/meta", () => {
  useFreshState()

  it("merges entries into the folder index and surfaces them as media", async () => {
    const etag = await seedPhoto("Trips/a.jpg")
    const other = await seedPhoto("Trips/b.jpg")
    let res = await meta("Trips", {
      "a.jpg": {
        etag,
        w: 4032,
        h: 3024,
        taken: "2024-05-01T18:30:00",
        camera: "Fujifilm X100V",
        iso: 160,
        gps: { lat: 22.3, lng: 114.2 },
      },
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ updated: 1 })
    res = await meta("Trips", {
      "b.jpg": { etag: `"${other}"`, w: 1080, h: 1920, durationMs: 4200 },
    })
    expect(await res.json()).toEqual({ updated: 1 })

    const index = (await (await bucket().get(
      await photoIndexKey("Trips")
    ))!.json()) as { entries: Record<string, unknown> }
    expect(Object.keys(index.entries).sort()).toEqual(["a.jpg", "b.jpg"])

    const { items } = await allPhotos()
    const a = items.find((item) => item.key === "Trips/a.jpg")!
    expect(a.media).toEqual({ w: 4032, h: 3024, taken: "2024-05-01T18:30:00" })
    expect(items.find((item) => item.key === "Trips/b.jpg")!.media).toEqual({
      w: 1080,
      h: 1920,
      durationMs: 4200,
    })

    const list = (await (
      await call("/api/list?path=Trips&media=1", { headers: owner })
    ).json()) as ListResponse
    expect(list.items.find((item) => item.name === "a.jpg")?.media?.w).toBe(
      4032
    )

    // A stale entry (the file changed) is not reported.
    await putFile("Trips/a.jpg", "new bytes", {
      httpMetadata: { contentType: "image/jpeg" },
    })
    const after = await allPhotos()
    expect(
      after.items.find((item) => item.key === "Trips/a.jpg")!.media
    ).toBeUndefined()
  })

  it("flags entries written before EXIF was read so the client re-reads them once", async () => {
    const names = ["old.jpg", "fixed.jpg", "dated.jpg", "clip.mp4"]
    const etags = await Promise.all(
      names.map((name) => seedPhoto(`Cam/${name}`))
    )
    await meta("Cam", {
      "old.jpg": { etag: etags[0], w: 4000, h: 3000 },
      "fixed.jpg": { etag: etags[1], w: 4000, h: 3000, v: 2 },
      "dated.jpg": {
        etag: etags[2],
        w: 4000,
        h: 3000,
        taken: "2024-05-01T18:30:00",
      },
      "clip.mp4": { etag: etags[3], w: 1920, h: 1080, durationMs: 1000 },
    })
    const index = (await (await bucket().get(
      await photoIndexKey("Cam")
    ))!.json()) as { entries: Record<string, { v?: number }> }
    expect(index.entries["fixed.jpg"]!.v).toBe(2)
    const { items } = await allPhotos()
    const stale = Object.fromEntries(
      items.map((item) => [item.key, item.media?.exifStale === true])
    )
    expect(stale).toEqual({
      "Cam/old.jpg": true,
      "Cam/fixed.jpg": false,
      "Cam/dated.jpg": false,
      "Cam/clip.mp4": false,
    })
  })

  it("drops invalid entries and names", async () => {
    const etag = await seedPhoto("x/a.jpg")
    const res = await meta("x", {
      "a.jpg": {
        etag,
        w: 10,
        h: 20,
        taken: "yesterday",
        iso: -4,
        camera: "  Leica  ",
      },
      "../evil.jpg": { etag, w: 1, h: 1 },
      "b.jpg": { etag, w: 0, h: 1 },
      "c.jpg": "nope",
    })
    expect(await res.json()).toEqual({ updated: 1 })
    const index = (await (await bucket().get(
      await photoIndexKey("x")
    ))!.json()) as { entries: Record<string, unknown> }
    expect(index.entries["a.jpg"]).toEqual({
      etag,
      w: 10,
      h: 20,
      camera: "Leica",
    })
  })

  it("validates the request and the caller", async () => {
    expect(
      (
        await call("/api/photos/meta", {
          method: "POST",
          json: { dir: "x" },
          headers: owner,
        })
      ).status
    ).toBe(400)
    expect((await meta("_$flaredrive$", {})).status).toBe(400)
    const many = Object.fromEntries(
      Array.from({ length: 1001 }, (_, i) => [
        `${i}.jpg`,
        { etag: "abcdef0123456789", w: 1, h: 1 },
      ])
    )
    expect((await meta("x", many)).status).toBe(400)
    expect((await meta("x", {}, {})).status).toBe(401)

    const { key: ro } = await createToken({
      name: "ro",
      scopes: ["api"],
      readOnly: true,
    })
    expect(
      (await meta("x", {}, { Authorization: `Bearer ${ro}` })).status
    ).toBe(403)
    const { key: confined } = await createToken({
      name: "c",
      scopes: ["api"],
      root: "Photos",
    })
    expect(
      (await meta("Other", {}, { Authorization: `Bearer ${confined}` })).status
    ).toBe(403)

    const cookie = await login()
    expect(
      (
        await call("/api/photos/meta", {
          method: "POST",
          json: { dir: "", entries: {} },
          cookie,
        })
      ).status
    ).toBe(403)
    const ok = await call("/api/photos/meta", {
      method: "POST",
      json: { dir: "", entries: {} },
      cookie,
      headers: { Origin: ORIGIN },
    })
    expect(ok.status).toBe(200)
  })

  it("keeps concurrent writers' entries", async () => {
    const etags = await Promise.all(
      Array.from({ length: 8 }, (_, i) => seedPhoto(`c/${i}.jpg`))
    )
    const results = await Promise.all(
      etags.map((etag, i) =>
        meta("c", { [`${i}.jpg`]: { etag, w: 10 + i, h: 10 } })
      )
    )
    expect(results.every((res) => res.status === 200)).toBe(true)
    const index = (await (await bucket().get(
      await photoIndexKey("c")
    ))!.json()) as { entries: Record<string, unknown> }
    expect(Object.keys(index.entries)).toHaveLength(8)
  })
})
