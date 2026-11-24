import { describe, expect, it } from "vitest"

import { parseNavText } from "./nav"

describe("parseNavText", () => {
  it("groups links under # headings", () => {
    const nav = parseNavText(
      "# Work\nDocs | https://a.test\nhttps://b.test\n\n# Fun\nGame | http://c.test"
    )
    expect(nav.count).toBe(3)
    expect(nav.groups.map((g) => g.name)).toEqual(["Work", "Fun"])
    expect(nav.groups[0]!.links[1]).toEqual({
      title: "https://b.test",
      href: "https://b.test",
    })
  })
  it("puts leading links in an unnamed group and reports bad lines", () => {
    const nav = parseNavText(
      "T | https://a.test\nnot a link\njavascript:alert(1)"
    )
    expect(nav.groups[0]!.name).toBe("")
    expect(nav.badLines).toEqual([2, 3])
  })
  it("drops empty groups", () => {
    expect(parseNavText("# Empty\n# Full\nhttps://a.test").groups).toHaveLength(
      1
    )
  })
})
