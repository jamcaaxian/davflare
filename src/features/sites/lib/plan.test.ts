import type { ListItem } from "@shared/api"
import { describe, expect, it } from "vitest"

import { availableKinds, defaultKindFor, planFor } from "./plan"

function item(name: string, size = 10, isDir = false): ListItem {
  return {
    key: `x/${name}`,
    name,
    size,
    isDir,
    uploaded: null,
    updated: null,
    etag: null,
  }
}

describe("planFor", () => {
  it("album keeps photos (incl. HEIC) and counts the rest as ignored", () => {
    const plan = planFor("album", [
      item("a.jpg"),
      item("b.HEIC"),
      item("c.txt"),
      item("d", 0, true),
    ])
    expect(plan.files.map((f) => f.name)).toEqual(["a.jpg", "b.HEIC"])
    expect(plan.ignored).toBe(2)
    expect(plan.issue).toBeNull()
  })
  it("reports empty and over-limit selections", () => {
    expect(planFor("podcast", [item("a.txt")]).issue).toEqual({ type: "empty" })
    const many = Array.from({ length: 101 }, (_, i) => item(`f${i}.zip`))
    expect(planFor("downloads", many).issue).toMatchObject({
      type: "count",
      max: 100,
    })
    expect(
      planFor("album", [item("a.jpg", 2 * 1024 ** 3)]).issue
    ).toMatchObject({ type: "size" })
  })
  it("downloads picks the README as release notes", () => {
    const plan = planFor("downloads", [item("app.dmg"), item("README.md")])
    expect(plan.readme?.name).toBe("README.md")
    expect(plan.files.map((f) => f.name)).toEqual(["app.dmg"])
  })
  it("dir counts subfolders", () => {
    expect(planFor("dir", [item("a.txt"), item("sub", 0, true)]).subdirs).toBe(
      1
    )
  })
})

describe("availableKinds", () => {
  it("offers every folder kind for one folder and nav only without sources", () => {
    expect(availableKinds([item("f", 0, true)])).not.toContain("nav")
    expect(availableKinds([])).toContain("nav")
    expect(defaultKindFor([item("f", 0, true)])).toBe("site")
  })
  it("derives kinds from selected files", () => {
    expect(availableKinds([item("a.md"), item("b.jpg")])).toEqual([
      "album",
      "docs",
      "downloads",
    ])
    expect(defaultKindFor([item("a.md")])).toBe("docs")
    expect(availableKinds([item("a", 0, true), item("b", 0, true)])).toEqual([])
  })
})
