import MarkdownIt from "markdown-it"
import type { ListItem } from "@shared/api"
import { describe, expect, it } from "vitest"

import {
  createDocsMarkdown,
  docsIssue,
  docsScopeOf,
  parseDoc,
  renderDocsSite,
  resolveDocImages,
  resolveRelativeKey,
} from "./docs"

const md = createDocsMarkdown(MarkdownIt)
const file = (key: string) => ({ key, name: key.split("/").pop()!, size: 10 })
const img = (key: string): ListItem => ({
  key,
  name: key.split("/").pop()!,
  size: 5,
  isDir: false,
  uploaded: null,
  updated: null,
  etag: null,
})

describe("docs helpers", () => {
  it("computes the common scope and resolves relative keys", () => {
    expect(docsScopeOf(["n/a/x.md", "n/a/b/y.md"])).toBe("n/a")
    expect(docsScopeOf(["x.md"])).toBe("")
    expect(resolveRelativeKey("n/a", "../pic.png")).toBe("n/pic.png")
    expect(resolveRelativeKey("", "../pic.png")).toBeNull()
  })
  it("checks docs limits", () => {
    expect(docsIssue(0, 0, 0)).toEqual({ type: "empty" })
    expect(docsIssue(150, 60, 1)).toMatchObject({ type: "count", max: 200 })
    expect(docsIssue(1, 0, 200 * 1024 ** 2)).toMatchObject({ type: "size" })
    expect(docsIssue(3, 2, 1000)).toBeNull()
  })
})

describe("docs parsing and rendering", () => {
  it("takes the first h1 as title and collects image refs once", () => {
    const doc = parseDoc(
      md,
      file("n/a.md"),
      "# Hello *there*\n![x](p.png) ![x](p.png) ![[q.png]] ![](https://e.test/z.png)"
    )
    expect(doc.title).toBe("Hello there")
    expect(doc.refs).toEqual([
      { kind: "md", target: "p.png" },
      { kind: "wiki", target: "q.png" },
    ])
  })
  it("renders pages with rewritten images, note links and wikilinks, and escapes raw html", async () => {
    const a = parseDoc(
      md,
      file("n/a.md"),
      "# A\n![x](p.png)\n[B](b.md#top) [[b]] [gone](c.md)\n<script>alert(1)</script>"
    )
    const b = parseDoc(md, file("n/b.md"), "# B")
    const byRef = new Map([["md\u0000n\u0000p.png", "n/p.png"]])
    const site = renderDocsSite(md, {
      lang: "en",
      title: "Site",
      docs: [a, b],
      pageNames: ["a.html", "b.html"],
      byRef,
      imageRels: new Map([["n/p.png", "assets/p.png"]]),
    })
    const html = site.pages[0]!.html
    expect(html).toContain('src="assets/p.png"')
    expect(html).toContain('href="b.html#top"')
    expect(html).toContain('<a href="b.html">b</a>')
    expect(html).not.toContain('href="c.md"')
    expect(html).not.toContain("<script>alert")
    expect(site.index).toContain("a.html")
  })
  it("resolves images inside the scope and counts outside/missing ones", async () => {
    const doc = parseDoc(
      md,
      file("n/a.md"),
      "![ok](p.png) ![gone](nope.png) ![out](../o.png)"
    )
    const listing: Record<string, ListItem[]> = { n: [img("n/p.png")] }
    const result = await resolveDocImages([doc], {
      listDir: async (dir) => listing[dir] ?? [],
    })
    expect(result.images.map((i) => i.key)).toEqual(["n/p.png"])
    expect(result.missing).toBe(1)
    expect(result.outOfScope).toBe(1)
  })
})
