import { describe, expect, it } from "vitest"
import type { TrashItem } from "@shared/api"

import {
  filterTrash,
  groupByDeletedDay,
  purgeIn,
  summarizeRestore,
} from "./trash"

const now = new Date(2026, 10, 24, 15, 0, 0).getTime()
const item = (
  name: string,
  deletedAt: Date,
  extra: Partial<TrashItem> = {}
): TrashItem => ({
  trashKey: name,
  originalKey: `Docs/${name}`,
  name,
  deletedAt: deletedAt.toISOString(),
  size: 1,
  ...extra,
})

describe("purgeIn", () => {
  it("counts whole days left, rounded up, and warns in the last day", () => {
    expect(purgeIn(new Date(now).toISOString(), now)).toEqual({
      kind: "days",
      days: 30,
    })
    expect(purgeIn(new Date(now - 10 * 86_400_000).toISOString(), now)).toEqual(
      { kind: "days", days: 20 }
    )
    expect(
      purgeIn(new Date(now - 29.5 * 86_400_000).toISOString(), now)
    ).toEqual({ kind: "soon" })
    expect(purgeIn(new Date(now - 40 * 86_400_000).toISOString(), now)).toEqual(
      { kind: "soon" }
    )
  })
  it("honours another retention", () => {
    expect(purgeIn(new Date(now).toISOString(), now, 7)).toEqual({
      kind: "days",
      days: 7,
    })
  })
  it("never purges when retention is off", () => {
    expect(
      purgeIn(new Date(now - 400 * 86_400_000).toISOString(), now, -1)
    ).toEqual({ kind: "never" })
  })
})

describe("groupByDeletedDay", () => {
  it("groups by local day, newest first", () => {
    const groups = groupByDeletedDay(
      [
        item("old", new Date(2026, 10, 1, 9)),
        item("a", new Date(2026, 10, 24, 8)),
        item("b", new Date(2026, 10, 24, 14)),
        item("y", new Date(2026, 10, 23, 23, 59)),
      ],
      now
    )
    expect(groups.map((g) => g.bucket.kind)).toEqual([
      "today",
      "yesterday",
      "date",
    ])
    expect(groups[0]!.items.map((i) => i.name)).toEqual(["b", "a"])
  })
})

describe("filterTrash", () => {
  it("matches name or original path", () => {
    const items = [
      item("Report.pdf", new Date(now)),
      item("x.png", new Date(now), { originalKey: "Photos/trip/x.png" }),
    ]
    expect(filterTrash(items, "report")).toHaveLength(1)
    expect(filterTrash(items, "TRIP")).toHaveLength(1)
    expect(filterTrash(items, " ")).toHaveLength(2)
  })
})

describe("summarizeRestore", () => {
  it("separates restored, conflicts and errors", () => {
    const summary = summarizeRestore([
      { trashKey: "a", status: "restored" },
      { trashKey: "b", status: "conflict", message: "exists" },
      { trashKey: "c", status: "error" },
    ])
    expect(summary.restored).toEqual(["a"])
    expect(summary.conflicts).toHaveLength(1)
    expect(summary.errors).toHaveLength(1)
  })
})
