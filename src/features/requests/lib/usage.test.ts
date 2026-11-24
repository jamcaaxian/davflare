import { describe, expect, it } from "vitest"
import type { CollectView } from "@shared/api"

import { matchesRequest, usagePercent, usageTone } from "./usage"

describe("usage", () => {
  it("computes a clamped percentage", () => {
    expect(usagePercent(50, 200)).toBe(25)
    expect(usagePercent(500, 200)).toBe(100)
    expect(usagePercent(0, 200)).toBe(0)
    expect(usagePercent(5, 0)).toBe(0)
    expect(usagePercent(NaN, 10)).toBe(0)
  })
  it("flags nearly full and full", () => {
    expect(usageTone(10)).toBe("ok")
    expect(usageTone(80)).toBe("warn")
    expect(usageTone(100)).toBe("full")
  })
})

function request(over: Partial<CollectView>): CollectView {
  return {
    token: "t",
    url: "u",
    folder: "Inbox/Photos",
    name: "Photos",
    note: "Wedding",
    createdAt: "",
    expiresAt: "",
    disabledAt: null,
    status: "active",
    limits: { maxFileBytes: 1, maxFiles: 1, maxTotalBytes: 1 },
    usage: { files: 0, bytes: 0 },
    pendingCount: 0,
    ...over,
  }
}

describe("matchesRequest", () => {
  it("filters by status and text in name, note and folder", () => {
    expect(matchesRequest(request({}), "wedding", "all")).toBe(true)
    expect(matchesRequest(request({}), "inbox", "all")).toBe(true)
    expect(matchesRequest(request({}), "nope", "all")).toBe(false)
    expect(matchesRequest(request({ status: "disabled" }), "", "active")).toBe(
      false
    )
    expect(matchesRequest(request({ status: "expired" }), "", "closed")).toBe(
      true
    )
  })
})
