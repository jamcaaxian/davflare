import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { downloadArchive, downloadFile, downloadItems } from "./downloads"

describe("downloads", () => {
  let clicked: Array<{ href: string; download: string }>
  let submitted: Array<{
    action: string
    method: string
    enctype: string
    fields: Record<string, string>
  }>

  beforeEach(() => {
    vi.useFakeTimers()
    clicked = []
    submitted = []
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      clicked.push({
        href: this.getAttribute("href") ?? "",
        download: this.download,
      })
    })
    vi.spyOn(HTMLFormElement.prototype, "submit").mockImplementation(function (
      this: HTMLFormElement
    ) {
      const fields: Record<string, string> = {}
      for (const input of this.querySelectorAll("input"))
        fields[input.name] = input.value
      submitted.push({
        action: this.getAttribute("action") ?? "",
        method: this.method,
        enctype: this.enctype,
        fields,
      })
    })
  })

  afterEach(() => {
    vi.runOnlyPendingTimers()
    vi.useRealTimers()
    vi.restoreAllMocks()
    document.body.innerHTML = ""
  })

  it("hands a single file to the browser through a native download link", () => {
    downloadFile({ key: "Photos/a b.jpg", size: 10 })
    expect(clicked).toHaveLength(1)
    expect(clicked[0].href).toContain("/api/download?path=")
    expect(decodeURIComponent(clicked[0].href)).toContain("Photos/a b.jpg")
    expect(clicked[0].download).toBe("a b.jpg")
  })

  it("posts a multi-selection as a urlencoded form with keys and base", () => {
    downloadArchive({ keys: ["Trips/a.jpg", "Trips/sub/"], base: "Trips" })
    expect(submitted).toHaveLength(1)
    expect(submitted[0].action).toContain("/api/archive")
    expect(submitted[0].method).toBe("post")
    expect(submitted[0].enctype).toBe("application/x-www-form-urlencoded")
    expect(JSON.parse(submitted[0].fields.keys)).toEqual([
      "Trips/a.jpg",
      "Trips/sub",
    ])
    expect(submitted[0].fields.base).toBe("Trips")
  })

  it("ignores an empty archive request", () => {
    downloadArchive({ keys: [] })
    expect(submitted).toHaveLength(0)
  })

  it("downloadItems: one file downloads directly, several items become an archive", () => {
    downloadItems([{ key: "x.jpg" }], "")
    expect(clicked).toHaveLength(1)
    downloadItems([{ key: "d/a.jpg" }, { key: "d/b.jpg" }], "d")
    expect(submitted).toHaveLength(1)
    expect(JSON.parse(submitted[0].fields.keys)).toEqual(["d/a.jpg", "d/b.jpg"])
  })

  it("downloadItems: a folder downloads as a zip link", () => {
    downloadItems([{ key: "Trips/", isDir: true }], "")
    expect(clicked).toHaveLength(1)
    expect(clicked[0].href).toContain("/api/archive")
    expect(clicked[0].download).toBe("Trips.zip")
  })
})
