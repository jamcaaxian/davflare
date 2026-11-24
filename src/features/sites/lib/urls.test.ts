import { describe, expect, it } from "vitest"

import { hostnameProblem, podcastFeedUrl, publicUrl } from "./urls"

describe("urls", () => {
  it("prefers the custom domain", () => {
    expect(
      publicUrl({ slug: "a", hostname: "a.example.com" }, "sites.test")
    ).toBe("https://a.example.com/")
    expect(publicUrl({ slug: "a" }, "sites.test")).toBe("https://sites.test/a/")
    expect(publicUrl({ slug: "a" }, null)).toBeNull()
    expect(podcastFeedUrl("sites.test", "pod")).toBe(
      "https://sites.test/pod/feed.xml"
    )
  })
  it("validates hostnames like the server", () => {
    expect(hostnameProblem("", null)).toBeNull()
    expect(hostnameProblem("blog.example.com", "sites.example.com")).toBeNull()
    expect(hostnameProblem("localhost", null)).toBe("invalid")
    expect(hostnameProblem("1.2.3.4", null)).toBe("invalid")
    expect(hostnameProblem("sites.example.com", "sites.example.com")).toBe(
      "same-as-sites"
    )
  })
})
