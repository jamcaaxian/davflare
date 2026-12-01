/**
 * Behaviour that deliberately differs from the legacy server (docs/architecture.md §3.7), plus the
 * v1 thumbnail ref lifecycle (ported from legacy webdavThumbnailGc.test.ts, adapted to the trash).
 */
import { describe, expect, it } from "vitest"
import { R2_KEYS } from "@shared/constants"
import {
  bucket,
  call,
  ORIGIN,
  ownerBasic,
  putDir,
  putFile,
  useFreshState,
} from "../test/helpers"

const AUTH = ownerBasic()
const D1 = "1".repeat(40)
const D2 = "2".repeat(40)
const thumbKey = (digest: string) => `${R2_KEYS.thumbnailsV1}${digest}.png`
const refKey = (digest: string, path: string) =>
  `${R2_KEYS.thumbnailRefsV1}${digest}/${path}`

function dav(
  path: string,
  method: string,
  headers: Record<string, string> = {},
  body?: BodyInit
) {
  return call(`/webdav${path}`, {
    method,
    headers: { Authorization: AUTH, ...headers },
    body,
  })
}
const has = async (key: string) => (await bucket().head(key)) !== null
const text = async (key: string) => (await bucket().get(key))?.text()

async function trashRecords(): Promise<
  Array<{
    originalKey: string
    items: Array<{ source: string; target: string }>
  }>
> {
  const listing = await bucket().list({ prefix: R2_KEYS.trash })
  const records = listing.objects.filter((object) =>
    object.key.endsWith(".json")
  )
  return Promise.all(
    records.map(async (object) =>
      JSON.parse(await (await bucket().get(object.key))!.text())
    )
  )
}

async function uploadWithThumbnail(path: string, digest: string) {
  await dav(`/_$flaredrive$/thumbnails/${digest}.png`, "PUT", {}, "png-blob")
  const res = await dav(
    `/${path}`,
    "PUT",
    { "fd-thumbnail": digest },
    `body-${path}`
  )
  expect([201, 204]).toContain(res.status)
}

describe("webdav: safer deletes", () => {
  useFreshState()

  it("never deletes the whole drive", async () => {
    await putFile("a.txt", "A")
    expect((await dav("/", "DELETE")).status).toBe(403)
    expect(await has("a.txt")).toBe(true)
  })

  it("puts deleted content into the trash with a restorable record", async () => {
    await putDir("album")
    await putFile("album/1.jpg", "one")
    expect((await dav("/album/", "DELETE")).status).toBe(204)
    const [record] = await trashRecords()
    expect(record!.originalKey).toBe("album")
    expect(record!.items.map((item) => item.source).sort()).toEqual([
      "album",
      "album/1.jpg",
    ])
    for (const item of record!.items) expect(await has(item.target)).toBe(true)
  })

  it("deletes zero-byte files and OS droppings for good", async () => {
    for (const key of [
      "empty.txt",
      "._photo.jpg",
      ".DS_Store",
      "~$report.docx",
    ]) {
      await putFile(key, key === "empty.txt" ? "" : "junk")
      expect((await dav(`/${encodeURIComponent(key)}`, "DELETE")).status).toBe(
        204
      )
      expect(await has(key)).toBe(false)
    }
    expect(await trashRecords()).toEqual([])
  })
})

describe("webdav: copy before delete", () => {
  useFreshState()

  it("a file replaces a folder without losing the source", async () => {
    await putFile("a.txt", "A")
    await putDir("target")
    await putFile("target/old.txt", "old")
    const res = await dav("/a.txt", "MOVE", {
      Destination: `${ORIGIN}/webdav/target`,
    })
    expect(res.status).toBe(204)
    expect(await text("target")).toBe("A")
    expect(await has("target/old.txt")).toBe(false)
    expect(await has("a.txt")).toBe(false)
  })

  it("a folder replaces a folder: new content in, stale entries out", async () => {
    await putFile("src/keep.txt", "new")
    await putFile("dst/keep.txt", "old")
    await putFile("dst/stale.txt", "stale")
    expect(
      (await dav("/src/", "COPY", { Destination: `${ORIGIN}/webdav/dst/` }))
        .status
    ).toBe(204)
    expect(await text("dst/keep.txt")).toBe("new")
    expect(await has("dst/stale.txt")).toBe(false)
    expect(await text("src/keep.txt")).toBe("new")
  })

  it("Depth 0 COPY of a folder creates only the collection", async () => {
    await putDir("docs")
    await putFile("docs/a.txt", "A")
    expect(
      (
        await dav("/docs/", "COPY", {
          Destination: `${ORIGIN}/webdav/shallow/`,
          Depth: "0",
        })
      ).status
    ).toBe(201)
    expect((await bucket().head("shallow"))?.httpMetadata?.contentType).toBe(
      "application/x-directory"
    )
    expect(await has("shallow/a.txt")).toBe(false)
  })

  it("moves keep the logical modification time", async () => {
    await putFile("a.txt", "A", { customMetadata: { mtime: "1600000000000" } })
    await dav("/a.txt", "MOVE", { Destination: `${ORIGIN}/webdav/b.txt` })
    const xml = await (await dav("/b.txt", "PROPFIND", { Depth: "0" })).text()
    expect(xml).toContain(
      `<d:getlastmodified>${new Date(1_600_000_000_000).toUTCString()}</d:getlastmodified>`
    )
  })
})

describe("webdav: v1 thumbnail refs", () => {
  useFreshState()

  it("PUT with fd-thumbnail writes a ref; duplicates share the thumbnail", async () => {
    await uploadWithThumbnail("a.png", D1)
    await uploadWithThumbnail("b.png", D1)
    expect(await has(refKey(D1, "a.png"))).toBe(true)
    expect(await has(refKey(D1, "b.png"))).toBe(true)
    expect((await bucket().head("a.png"))?.customMetadata?.thumbnail).toBe(D1)
  })

  it("a missing thumbnail object is 409 and leaves no ref", async () => {
    const res = await dav("/a.png", "PUT", { "fd-thumbnail": D2 }, "x")
    expect(res.status).toBe(409)
    expect(await has(refKey(D2, "a.png"))).toBe(false)
  })

  it("deleting moves the ref to the trash copy, so the thumbnail survives for a restore", async () => {
    await uploadWithThumbnail("a.png", D1)
    expect((await dav("/a.png", "DELETE")).status).toBe(204)
    expect(await has(refKey(D1, "a.png"))).toBe(false)
    expect(await has(thumbKey(D1))).toBe(true)
    const [record] = await trashRecords()
    expect(await has(refKey(D1, record!.items[0]!.target))).toBe(true)
  })

  it("overwriting with another digest releases the old thumbnail; without one it is kept", async () => {
    await uploadWithThumbnail("a.png", D1)
    await uploadWithThumbnail("a.png", D2)
    expect(await has(refKey(D1, "a.png"))).toBe(false)
    expect(await has(thumbKey(D1))).toBe(false)
    expect(await has(refKey(D2, "a.png"))).toBe(true)
    expect([201, 204]).toContain(
      (await dav("/a.png", "PUT", {}, "replaced")).status
    )
    expect((await bucket().head("a.png"))?.customMetadata?.thumbnail).toBe(D2)
    expect(await has(refKey(D2, "a.png"))).toBe(true)
  })

  it("COPY adds a ref; COPY over another thumbnail releases it; MOVE re-points the ref", async () => {
    await uploadWithThumbnail("a.png", D1)
    await uploadWithThumbnail("c.png", D2)
    expect(
      (await dav("/a.png", "COPY", { Destination: `${ORIGIN}/webdav/c.png` }))
        .status
    ).toBe(204)
    expect(await has(refKey(D2, "c.png"))).toBe(false)
    expect(await has(thumbKey(D2))).toBe(false)
    expect(await has(refKey(D1, "c.png"))).toBe(true)
    expect(
      (await dav("/a.png", "MOVE", { Destination: `${ORIGIN}/webdav/m.png` }))
        .status
    ).toBe(201)
    expect(await has(refKey(D1, "a.png"))).toBe(false)
    expect(await has(refKey(D1, "m.png"))).toBe(true)
    expect(await has(thumbKey(D1))).toBe(true)
  })

  it("multipart create registers the ref before the object exists; bad digests are ignored", async () => {
    await dav(`/_$flaredrive$/thumbnails/${D1}.png`, "PUT", {}, "png")
    expect(
      (await dav("/big.png?uploads", "POST", { "fd-thumbnail": D1 })).status
    ).toBe(200)
    expect(await has(refKey(D1, "big.png"))).toBe(true)
    expect([201, 204]).toContain(
      (await dav("/evil.png", "PUT", { "fd-thumbnail": "../../evil" }, "x"))
        .status
    )
    expect(
      (await bucket().head("evil.png"))?.customMetadata?.thumbnail
    ).toBeUndefined()
  })
})
