import { describe, expect, it } from "vitest"
import { unquoteEtag } from "@shared/api/thumbs"
import { bucket, putFile, useFreshState } from "../../test/helpers"
import { sweepReplacedThumbs, thumbKey, writeThumb } from "./index"

const PIXELS = new Uint8Array([1, 2, 3])

describe("sweepReplacedThumbs", () => {
  useFreshState()

  it("deletes only thumbnails whose source was overwritten", async () => {
    const same = unquoteEtag((await putFile("keep.jpg", "same"))!.httpEtag)
    const old = unquoteEtag((await putFile("edited.jpg", "old"))!.httpEtag)
    await putFile("edited.jpg", "new")

    await writeThumb(bucket(), same, "grid", PIXELS, "image/webp", {
      w: 1,
      h: 1,
      src: "keep.jpg",
    })
    await writeThumb(bucket(), old, "grid", PIXELS, "image/webp", {
      w: 1,
      h: 1,
      src: "edited.jpg",
    })
    await writeThumb(bucket(), old, "view", PIXELS, "image/webp", {
      w: 1,
      h: 1,
      src: "edited.jpg",
    })
    await writeThumb(
      bucket(),
      "deadbeefdeadbeef",
      "grid",
      PIXELS,
      "image/webp",
      { w: 1, h: 1, src: "moved-away.jpg" }
    )
    await writeThumb(
      bucket(),
      "feedfacefeedface",
      "grid",
      PIXELS,
      "image/webp",
      { w: 1, h: 1 }
    )

    const result = await sweepReplacedThumbs(bucket())
    expect(result).toMatchObject({ deleted: 2, done: true })
    expect(await bucket().head(thumbKey(same, "grid"))).not.toBeNull()
    expect(await bucket().head(thumbKey(old, "grid"))).toBeNull()
    expect(await bucket().head(thumbKey(old, "view"))).toBeNull()
    expect(
      await bucket().head(thumbKey("deadbeefdeadbeef", "grid"))
    ).not.toBeNull()
    expect(
      await bucket().head(thumbKey("feedfacefeedface", "grid"))
    ).not.toBeNull()
  })

  it("resumes across runs with a stored cursor", async () => {
    for (let i = 0; i < 5; i++) {
      await writeThumb(
        bucket(),
        `abcdef01234567${i}0`,
        "grid",
        PIXELS,
        "image/webp",
        { w: 1, h: 1 }
      )
    }
    const first = await sweepReplacedThumbs(bucket(), { page: 2 })
    expect(first.done).toBe(false)
    const second = await sweepReplacedThumbs(bucket(), { page: 2 })
    expect(second.done).toBe(false)
    const third = await sweepReplacedThumbs(bucket(), { page: 2 })
    expect(third).toMatchObject({ scanned: 1, done: true })
  })
})
