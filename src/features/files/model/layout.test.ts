import { describe, expect, it } from "vitest"

import {
  chunkLayout,
  mergeMountedRows,
  navigateGrid,
  type NavRow,
} from "./grid-nav"

const KEYS = Array.from({ length: 12 }, (_, index) => `p${index}`)

describe("photo wall layout", () => {
  it("uses mounted justified rows and estimates the rest", () => {
    const mounted: NavRow[] = [
      { keys: ["p4", "p5"], columns: 2, centers: [100, 400] },
      { keys: ["p6", "p7", "p8"], columns: 3, centers: [60, 200, 420] },
    ]
    const layout = mergeMountedRows(KEYS, mounted, 4)
    expect(layout.map((row) => row.keys)).toEqual([
      ["p0", "p1", "p2", "p3"],
      ["p4", "p5"],
      ["p6", "p7", "p8"],
      ["p9", "p10", "p11"],
    ])
    // Up/down follow pixel centres between rows of different widths.
    expect(navigateGrid(layout, "p5", "down")).toBe("p8")
    expect(navigateGrid(layout, "p7", "up")).toBe("p4")
    // Home/End and paging still reach unmounted keys.
    expect(navigateGrid(layout, "p6", "end")).toBe("p11")
    expect(navigateGrid(layout, "p6", "pageUp", 5)).toBe("p0")
  })

  it("falls back to the estimate when the DOM is stale or empty", () => {
    expect(mergeMountedRows(KEYS, [], 5)).toEqual(chunkLayout(KEYS, 5))
    const stale: NavRow[] = [{ keys: ["p4", "gone"], columns: 2 }]
    expect(mergeMountedRows(KEYS, stale, 5)).toEqual(chunkLayout(KEYS, 5))
  })

  it("maps columns proportionally when centres are unknown", () => {
    const layout: NavRow[] = [
      { keys: ["a", "b", "c", "d"], columns: 4 },
      { keys: ["e", "f"], columns: 2 },
    ]
    expect(navigateGrid(layout, "d", "down")).toBe("f")
    expect(navigateGrid(layout, "b", "down")).toBe("e")
    expect(navigateGrid(layout, "f", "up")).toBe("d")
  })
})
