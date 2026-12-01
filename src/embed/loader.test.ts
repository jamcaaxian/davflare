import { describe, expect, it } from "vitest"

import { createDriveHost } from "./loader"

describe("drive host (drive.js)", () => {
  it("puts the drive in an iframe pointing at the frame page with the instance", () => {
    const host = createDriveHost()
    const target = document.createElement("div")
    document.body.append(target)
    host.mount(target, "https://drive.example.com/x?y=1")
    const frame = target.querySelector("iframe")!
    expect(frame.getAttribute("src")).toBe(
      "drive/drive-frame.html?instance=" +
        encodeURIComponent("https://drive.example.com/x?y=1")
    )
    target.remove()
  })

  it("keeps the iframe for the same address and replaces it for another", () => {
    const host = createDriveHost()
    const target = document.createElement("div")
    document.body.append(target)
    host.mount(target, "https://a.example.com")
    const first = target.querySelector("iframe")
    host.mount(target, "https://a.example.com")
    expect(target.querySelector("iframe")).toBe(first)
    host.mount(target, "https://b.example.com")
    expect(target.querySelectorAll("iframe")).toHaveLength(1)
    expect(target.querySelector("iframe")).not.toBe(first)
    target.remove()
  })

  it("reload asks the framed app to reload, and rebuilds the frame if it is not up yet", () => {
    const host = createDriveHost()
    const target = document.createElement("div")
    document.body.append(target)
    host.reload() // before any mount: nothing
    host.mount(target, "https://a.example.com")
    const frame = target.querySelector("iframe")!
    let called = 0
    Object.defineProperty(frame, "contentWindow", {
      configurable: true,
      value: { DavflareDrive: { reload: () => called++ } },
    })
    host.reload()
    expect(called).toBe(1)
    expect(target.querySelector("iframe")).toBe(frame)
    Object.defineProperty(frame, "contentWindow", {
      configurable: true,
      value: {},
    })
    host.reload()
    expect(target.querySelector("iframe")).not.toBe(frame)
    target.remove()
  })
})
