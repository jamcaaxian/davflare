import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { META, R2_KEYS } from "@shared/constants"
import { putDir, putFile, useFreshState } from "../../test/helpers"
import { softDelete, trashRecordKey, type TrashRecord } from "./index"

const DIGEST = "b".repeat(40)

async function readRecord(id: string): Promise<TrashRecord> {
  return JSON.parse(
    await (await env.BUCKET.get(trashRecordKey(id)))!.text()
  ) as TrashRecord
}

describe("trash.softDelete", () => {
  useFreshState()

  it("moves a file into the trash with a legacy-shaped record", async () => {
    await putFile("docs/a.txt", "hello", {
      customMetadata: { [META.thumbnail]: DIGEST },
    })
    await env.BUCKET.put(`${R2_KEYS.thumbnailRefsV1}${DIGEST}/docs/a.txt`, "")
    const [result] = await softDelete(env, ["docs/a.txt"])
    expect(result.key).toBe("docs/a.txt")
    expect(result.objects).toBe(1)
    expect(await env.BUCKET.head("docs/a.txt")).toBeNull()

    const record = await readRecord(result.trashKey)
    expect(record).toMatchObject({
      originalKey: "docs/a.txt",
      name: "a.txt",
      size: 5,
      virtualDir: false,
    })
    expect(record.state).toBeUndefined()
    expect(record.items).toEqual([
      {
        source: "docs/a.txt",
        target: `${R2_KEYS.trash}${result.trashKey}/a.txt`,
      },
    ])
    expect(await (await env.BUCKET.get(record.items[0].target))?.text()).toBe(
      "hello"
    )
    // the copy keeps the thumbnail alive; the source ref is released
    expect(
      await env.BUCKET.head(`${R2_KEYS.thumbnailRefsV1}${DIGEST}/docs/a.txt`)
    ).toBeNull()
    expect(
      await env.BUCKET.head(
        `${R2_KEYS.thumbnailRefsV1}${DIGEST}/${record.items[0].target}`
      )
    ).not.toBeNull()
  })

  it("moves a folder with its marker and descendants", async () => {
    await putDir("album")
    await putFile("album/1.jpg", "one")
    await putFile("album/sub/2.jpg", "two")
    const [result] = await softDelete(env, ["album/"])
    const record = await readRecord(result.trashKey)
    expect(record.virtualDir).toBe(false)
    expect(record.items.map((item) => item.source).sort()).toEqual([
      "album",
      "album/1.jpg",
      "album/sub/2.jpg",
    ])
    expect(
      record.items.find((item) => item.source === "album/sub/2.jpg")?.target
    ).toBe(`${R2_KEYS.trash}${result.trashKey}/sub/2.jpg`)
    const remaining = await env.BUCKET.list({ prefix: "album" })
    expect(remaining.objects).toHaveLength(0)
  })

  it("marks prefix-only folders as virtual", async () => {
    await putFile("virtual/x.txt", "x")
    const [result] = await softDelete(env, ["virtual"])
    const record = await readRecord(result.trashKey)
    expect(record.virtualDir).toBe(true)
    expect(record.items).toHaveLength(1)
  })

  it("validates every key before mutating anything", async () => {
    await putFile("keep.txt", "k")
    await expect(
      softDelete(env, ["keep.txt", "missing.txt"])
    ).rejects.toMatchObject({ status: 404 })
    expect(await env.BUCKET.head("keep.txt")).not.toBeNull()
    await expect(
      softDelete(env, ["_$flaredrive$/config.json"])
    ).rejects.toMatchObject({ status: 404 })
  })
})
