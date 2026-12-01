import { describe, expect, it } from "vitest"

import {
  applyFilter,
  countByFilter,
  filterOf,
  searchItemToListItem,
} from "./model"

const hit = (key: string, contentType = "", size = 10) => ({
  key,
  size,
  uploaded: "2026-11-01T00:00:00Z",
  contentType,
  thumbnail: "",
})

describe("search results model", () => {
  it("turns hits into list items; directory markers become folders", () => {
    const file = searchItemToListItem(
      hit("Photos/2024/Kyoto.jpg", "image/jpeg")
    )
    expect(file).toMatchObject({
      key: "Photos/2024/Kyoto.jpg",
      name: "Kyoto.jpg",
      isDir: false,
      etag: null,
    })
    expect(file.thumbnail).toBeUndefined()
    expect(
      searchItemToListItem({ ...hit("a.jpg", "image/jpeg"), etag: '"abc"' })
        .etag
    ).toBe('"abc"')
    const folder = searchItemToListItem(
      hit("Photos/2024", "application/x-directory", 0)
    )
    expect(folder).toMatchObject({ name: "2024", isDir: true })
  })

  it("filters and counts by kind", () => {
    const items = [
      hit("a.jpg"),
      hit("b.MOV"),
      hit("c.pdf"),
      hit("d.md"),
      hit("e.zip"),
      hit("f.ts"),
      hit("g.woff2"),
      hit("folder", "application/x-directory"),
    ].map(searchItemToListItem)
    expect(items.map(filterOf)).toEqual([
      "images",
      "videos",
      "documents",
      "documents",
      "archives",
      "code",
      "other",
      "folders",
    ])
    const counts = countByFilter(items)
    expect(counts).toMatchObject({ all: 8, documents: 2, images: 1, audio: 0 })
    expect(applyFilter(items, "documents").map((item) => item.name)).toEqual([
      "c.pdf",
      "d.md",
    ])
    expect(applyFilter(items, "all")).toHaveLength(8)
  })
})
