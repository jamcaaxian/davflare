import { describe, expect, it } from "vitest"

import { checkImageFile, imageSnippet } from "./snippets"

const image = { name: 'cat [1] "x".png', url: "https://img.example.com/i/abc" }

describe("imageSnippet", () => {
  it("builds url, markdown and html with escaping", () => {
    expect(imageSnippet(image, "url")).toBe("https://img.example.com/i/abc")
    expect(imageSnippet(image, "markdown")).toBe(
      '![cat \\[1\\] "x".png](https://img.example.com/i/abc)'
    )
    expect(imageSnippet(image, "html")).toBe(
      '<img src="https://img.example.com/i/abc" alt="cat [1] &quot;x&quot;.png">'
    )
  })
  it("returns null while there is no public URL", () => {
    expect(imageSnippet({ name: "a.png", url: null }, "markdown")).toBeNull()
  })
})

describe("checkImageFile", () => {
  it("accepts images within the limit and rejects the rest", () => {
    expect(checkImageFile({ type: "image/png", size: 10 })).toBe("ok")
    expect(checkImageFile({ type: "application/pdf", size: 10 })).toBe("type")
    expect(checkImageFile({ type: "image/png", size: 0 })).toBe("empty")
    expect(checkImageFile({ type: "image/png", size: 21 * 1024 * 1024 })).toBe(
      "size"
    )
  })
})
