import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  checkPasteName,
  createPasteFile,
  defaultPasteName,
  numberedName,
  utf8Length,
  withTxt,
} from "./paste"

describe("paste helpers", () => {
  it("counts UTF-8 bytes, not characters", () => {
    expect(utf8Length("abc")).toBe(3)
    expect(utf8Length("你好")).toBe(6)
    expect(utf8Length("😀")).toBe(4)
  })
  it("names files by local time", () => {
    expect(defaultPasteName(new Date(2026, 10, 24, 9, 5, 7), "text")).toBe(
      "text 2026-11-24 09.05.07.txt"
    )
  })
  it("validates names and adds .txt", () => {
    expect(checkPasteName(" ")).toBe("empty")
    expect(checkPasteName("a/b")).toBe("slash")
    expect(checkPasteName("..")).toBe("dots")
    expect(checkPasteName("é".repeat(200))).toBe("long")
    expect(checkPasteName("ok")).toBeNull()
    expect(withTxt("note")).toBe("note.txt")
    expect(withTxt("note.TXT")).toBe("note.TXT")
  })
  it("numbers duplicates", () => {
    expect(numberedName("a.txt", 1)).toBe("a.txt")
    expect(numberedName("a.txt", 3)).toBe("a (3).txt")
    expect(numberedName("a", 2)).toBe("a (2)")
  })
})

describe("createPasteFile", () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal("fetch", fetchMock)
  })

  it("PUTs with If-None-Match and an encoded path", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 201 }))
    const key = await createPasteFile("我的 文件夹", "a b.txt", "hi")
    expect(key).toBe("我的 文件夹/a b.txt")
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(
      `/webdav/${encodeURIComponent("我的 文件夹")}/${encodeURIComponent("a b.txt")}`
    )
    expect(init.method).toBe("PUT")
    expect(new Headers(init.headers).get("If-None-Match")).toBe("*")
  })

  it("never overwrites: a 412 moves on to the next numbered name", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("exists", { status: 412 }))
      .mockResolvedValueOnce(new Response("exists", { status: 412 }))
      .mockResolvedValueOnce(new Response(null, { status: 201 }))
    expect(await createPasteFile("", "n.txt", "x")).toBe("n (3).txt")
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it("surfaces other failures", async () => {
    fetchMock.mockResolvedValueOnce(new Response("nope", { status: 507 }))
    await expect(createPasteFile("", "n.txt", "x")).rejects.toMatchObject({
      status: 507,
    })
  })
})
