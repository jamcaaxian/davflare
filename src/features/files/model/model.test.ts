import { describe, expect, it } from "vitest"

import { highlightSegments } from "@/features/search/highlight"

import {
  collectEntries,
  emptyDirectories,
  isExternalFileDrag,
  snapshotDrop,
  type DropEntry,
} from "./drop"
import {
  chunkLayout,
  listLayout,
  navigateGrid,
  typeAheadMatch,
  type NavRow,
} from "./grid-nav"
import { planPaste } from "./paste-plan"
import {
  clearSelection,
  clickSelect,
  EMPTY_SELECTION,
  marqueeSelection,
  moveTo,
  orderedSelection,
  pruneSelection,
  selectAll,
  toggleKey,
} from "./selection"

const ORDER = ["a", "b", "c", "d", "e"]
const keys = (set: ReadonlySet<string>) => [...set].sort()

describe("selection model", () => {
  it("plain click selects only the item and anchors there", () => {
    const state = clickSelect(EMPTY_SELECTION, "b", {}, ORDER)
    expect(keys(state.selected)).toEqual(["b"])
    expect(state.anchor).toBe("b")
    expect(state.focus).toBe("b")
  })

  it("⌘ toggles and ⇧ selects a range from the anchor", () => {
    let state = clickSelect(EMPTY_SELECTION, "b", {}, ORDER)
    state = clickSelect(state, "d", { toggle: true }, ORDER)
    expect(keys(state.selected)).toEqual(["b", "d"])
    state = clickSelect(state, "d", { toggle: true }, ORDER)
    expect(keys(state.selected)).toEqual(["b"])
    state = clickSelect(
      clickSelect(EMPTY_SELECTION, "b", {}, ORDER),
      "e",
      { range: true },
      ORDER
    )
    expect(keys(state.selected)).toEqual(["b", "c", "d", "e"])
    // ranges work backwards and keep the anchor
    state = clickSelect(state, "a", { range: true }, ORDER)
    expect(keys(state.selected)).toEqual(["a", "b"])
    expect(state.anchor).toBe("b")
  })

  it("⌘⇧ adds a range to the existing selection", () => {
    let state = clickSelect(EMPTY_SELECTION, "a", {}, ORDER)
    state = clickSelect(state, "c", { toggle: true }, ORDER)
    state = clickSelect(state, "e", { toggle: true, range: true }, ORDER)
    expect(keys(state.selected)).toEqual(["a", "c", "d", "e"])
  })

  it("keyboard moves select the target, ⇧ extends, ⌘ moves focus only", () => {
    let state = moveTo(EMPTY_SELECTION, "b", {}, ORDER)
    expect(keys(state.selected)).toEqual(["b"])
    state = moveTo(state, "d", { range: true }, ORDER)
    expect(keys(state.selected)).toEqual(["b", "c", "d"])
    state = moveTo(state, "e", { focusOnly: true }, ORDER)
    expect(keys(state.selected)).toEqual(["b", "c", "d"])
    expect(state.focus).toBe("e")
    state = toggleKey(state, "e")
    expect(keys(state.selected)).toEqual(["b", "c", "d", "e"])
  })

  it("Esc keeps the keyboard position; a click after a range re-anchors", () => {
    let state = clickSelect(EMPTY_SELECTION, "b", {}, ORDER)
    state = clickSelect(state, "d", { range: true }, ORDER)
    const cleared = clearSelection(state)
    expect(cleared.selected.size).toBe(0)
    expect(cleared.focus).toBe("d")
    expect(clearSelection(cleared)).toBe(cleared)
    state = clickSelect(state, "e", {}, ORDER)
    state = clickSelect(state, "c", { range: true }, ORDER)
    expect(keys(state.selected)).toEqual(["c", "d", "e"])
  })

  it("select all, marquee and pruning", () => {
    const all = selectAll(EMPTY_SELECTION, ORDER)
    expect(all.selected.size).toBe(5)
    expect(keys(marqueeSelection(new Set(["a"]), ["c", "d"], true))).toEqual([
      "a",
      "c",
      "d",
    ])
    expect(keys(marqueeSelection(new Set(["a"]), ["c"], false))).toEqual(["c"])
    const pruned = pruneSelection(all, new Set(["a", "c"]))
    expect(keys(pruned.selected)).toEqual(["a", "c"])
    expect(pruneSelection(pruned, new Set(["a", "c"]))).toBe(pruned)
    expect(orderedSelection(all, ["e", "a"])).toEqual(["e", "a"])
  })
})

describe("grid navigation", () => {
  // 5 folder chips (5 columns), then 7 files in a 3-column section.
  const layout: NavRow[] = [
    { keys: ["f1", "f2", "f3", "f4", "f5"], columns: 5 },
    { keys: ["x1", "x2", "x3"], columns: 3 },
    { keys: ["x4", "x5", "x6"], columns: 3 },
    { keys: ["x7"], columns: 3 },
  ]

  it("starts at the first item, End at the last", () => {
    expect(navigateGrid(layout, null, "down")).toBe("f1")
    expect(navigateGrid(layout, null, "end")).toBe("x7")
  })

  it("moves left/right in reading order across rows and clamps", () => {
    expect(navigateGrid(layout, "f5", "right")).toBe("x1")
    expect(navigateGrid(layout, "x1", "left")).toBe("f5")
    expect(navigateGrid(layout, "f1", "left")).toBe("f1")
  })

  it("maps columns between sections of different widths", () => {
    expect(navigateGrid(layout, "f5", "down")).toBe("x3")
    expect(navigateGrid(layout, "f3", "down")).toBe("x2")
    expect(navigateGrid(layout, "x2", "up")).toBe("f3")
    // short last row: land on its last item
    expect(navigateGrid(layout, "x6", "down")).toBe("x7")
    expect(navigateGrid(layout, "x7", "down")).toBe("x7")
  })

  it("pages by rows and past the edges to the first/last item", () => {
    expect(navigateGrid(layout, "f1", "pageDown", 2)).toBe("x4")
    expect(navigateGrid(layout, "x7", "pageDown", 2)).toBe("x7")
    expect(navigateGrid(layout, "f2", "pageUp", 2)).toBe("f1")
  })

  it("lists and chunked layouts", () => {
    expect(navigateGrid(listLayout(["a", "b", "c"]), "a", "down")).toBe("b")
    expect(
      navigateGrid(chunkLayout(["a", "b", "c", "d"], 2), "a", "down")
    ).toBe("c")
  })

  it("type-ahead finds names, cycles on repeated letters", () => {
    const entries = [
      { key: "1", name: "Apple" },
      { key: "2", name: "banana" },
      { key: "3", name: "Bread" },
      { key: "4", name: "Été" },
    ]
    expect(typeAheadMatch(entries, "b", null, "en")).toBe("2")
    expect(typeAheadMatch(entries, "b", "2", "en")).toBe("3")
    expect(typeAheadMatch(entries, "br", "2", "en")).toBe("3")
    expect(typeAheadMatch(entries, "ete", null, "en")).toBe("4")
    expect(typeAheadMatch(entries, "zz", null, "en")).toBeNull()
  })
})

describe("paste plan", () => {
  it("copies with unique names, including against earlier steps", () => {
    const plan = planPaste({
      keys: ["x/a.txt", "y/a.txt"],
      folder: "docs",
      op: "copy",
      existingNames: new Set(["a.txt"]),
      directories: new Set(),
    })
    expect(plan.steps).toEqual([
      { from: "x/a.txt", to: "docs/a (2).txt" },
      { from: "y/a.txt", to: "docs/a (3).txt" },
    ])
  })

  it("moves keep names, skip no-ops and refuse folders into themselves", () => {
    const plan = planPaste({
      keys: ["docs/same.txt", "photos", "photos/2024", "music/song.mp3"],
      folder: "photos/2024/kyoto",
      op: "cut",
      existingNames: new Set(),
      directories: new Set(["photos", "photos/2024"]),
    })
    expect(plan.invalid).toEqual(["photos", "photos/2024"])
    expect(plan.steps).toEqual([
      { from: "docs/same.txt", to: "photos/2024/kyoto/same.txt" },
      { from: "music/song.mp3", to: "photos/2024/kyoto/song.mp3" },
    ])
    const noop = planPaste({
      keys: ["docs/same.txt"],
      folder: "docs",
      op: "cut",
      existingNames: new Set(["same.txt"]),
      directories: new Set(),
    })
    expect(noop.unchanged).toEqual(["docs/same.txt"])
    expect(noop.steps).toEqual([])
  })
})

describe("drop collection", () => {
  const file = (name: string): DropEntry => ({
    name,
    isFile: true,
    isDirectory: false,
    file: (success) => success(new File(["x"], name)),
  })
  const dir = (name: string, children: DropEntry[]): DropEntry => {
    return {
      name,
      isFile: false,
      isDirectory: true,
      createReader: () => {
        // Two batches, then the terminating empty one (like Chrome).
        const batches = [children.slice(0, 1), children.slice(1), []]
        return { readEntries: (success) => success(batches.shift() ?? []) }
      },
    }
  }

  it("walks folders recursively with relative paths and skips OS clutter", async () => {
    const collected = await collectEntries(
      [
        dir("Trip", [
          file("a.jpg"),
          dir("day 2", [file("b.jpg"), file(".DS_Store")]),
          dir("empty", []),
        ]),
        file("notes.txt"),
      ],
      [new File(["y"], "loose.png")]
    )
    expect(collected.relativePaths).toEqual([
      "loose.png",
      "Trip/a.jpg",
      "Trip/day 2/b.jpg",
      "notes.txt",
    ])
    expect(collected.files.map((each) => each.name)).toEqual([
      "loose.png",
      "a.jpg",
      "b.jpg",
      "notes.txt",
    ])
    expect(collected.directories).toEqual(["Trip", "Trip/day 2", "Trip/empty"])
    expect(emptyDirectories(collected)).toEqual(["Trip/empty"])
  })
})

describe("search highlighting", () => {
  it("marks every case-insensitive occurrence of each term", () => {
    expect(highlightSegments("Holiday PHOTO photo.jpg", "photo")).toEqual([
      { text: "Holiday ", match: false },
      { text: "PHOTO", match: true },
      { text: " ", match: false },
      { text: "photo", match: true },
      { text: ".jpg", match: false },
    ])
    expect(highlightSegments("a<b>c", "<b>")).toEqual([
      { text: "a", match: false },
      { text: "<b>", match: true },
      { text: "c", match: false },
    ])
    expect(highlightSegments("Kyoto trip", "trip kyo")).toEqual([
      { text: "Kyo", match: true },
      { text: "to ", match: false },
      { text: "trip", match: true },
    ])
    expect(highlightSegments("name", "  ")).toEqual([
      { text: "name", match: false },
    ])
  })
})

describe("drop snapshot", () => {
  it("takes entries during the event and walks them afterwards", async () => {
    const photo = new File(["x"], "a.jpg")
    const entry: DropEntry = {
      name: "a.jpg",
      isFile: true,
      isDirectory: false,
      file: (ok) => ok(photo),
    }
    const transfer = {
      items: [
        { kind: "string", webkitGetAsEntry: () => null, getAsFile: () => null },
        { kind: "file", webkitGetAsEntry: () => entry, getAsFile: () => photo },
      ],
      files: [photo],
    }
    const collect = snapshotDrop(transfer as unknown as DataTransfer)
    // The DataTransfer is dead after the event; the snapshot must not need it any more.
    transfer.items = []
    const collected = await collect()
    expect(collected.relativePaths).toEqual(["a.jpg"])
  })

  it("falls back to plain files and tells OS drags from ours", async () => {
    const loose = new File(["y"], "b.png")
    const collected = await snapshotDrop({
      items: [],
      files: [loose],
    } as unknown as DataTransfer)()
    expect(collected.files).toEqual([loose])
    expect(
      isExternalFileDrag({ types: ["Files"] } as unknown as DataTransfer)
    ).toBe(true)
    expect(
      isExternalFileDrag({
        types: ["application/x-davflare-items", "text/plain"],
      } as unknown as DataTransfer)
    ).toBe(false)
    expect(isExternalFileDrag(null)).toBe(false)
  })
})
