import { describe, expect, it } from "vitest"

import { legacyRedirectTarget } from "./legacy-redirect"

const at = (hash: string, search = "", pathname = "/") =>
  legacyRedirectTarget({ pathname, search, hash })

describe("legacyRedirectTarget", () => {
  it("maps legacy pages", () => {
    expect(at("#/trash")).toBe("/trash")
    expect(at("#/shares")).toBe("/shares")
    expect(at("#/sites")).toBe("/sites")
    expect(at("#/images")).toBe("/images")
    expect(at("#/settings")).toBe("/settings")
    expect(at("#/setup")).toBe("/setup")
    expect(at("#/mcp")).toBe("/playground")
  })

  it("maps folder hashes, keeping names with reserved words and odd characters", () => {
    expect(at("#/Photos/2024/")).toBe("/files/Photos/2024")
    expect(at("#/sites/")).toBe("/files/sites")
    expect(at("#/a%20b/%E7%85%A7%E7%89%87/")).toBe(
      "/files/a%20b/%E7%85%A7%E7%89%87"
    )
    expect(at("#/100%25/")).toBe("/files/100%25")
  })

  it("maps ?p= share links only when there is no hash", () => {
    expect(at("", "?p=Photos/2024/")).toBe("/files/Photos/2024")
    expect(at("", "?p=/a b/&x=1")).toBe("/files/a%20b?x=1")
    expect(at("#/Docs/", "?p=Photos/")).toBe("/files/Docs")
  })

  it("leaves current URLs alone", () => {
    expect(at("")).toBeNull()
    expect(at("#/")).toBeNull()
    expect(at("#app-main")).toBeNull()
    expect(at("#/trash", "", "/files")).toBeNull()
  })
})
