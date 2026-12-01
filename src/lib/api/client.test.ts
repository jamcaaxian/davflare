import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  ApiError,
  apiJson,
  apiUrl,
  configureApi,
  sessionEvents,
} from "./client"

function respond(
  body: BodyInit | null,
  init: ResponseInit & { json?: boolean } = {}
) {
  const headers = new Headers(init.headers)
  if (init.json) headers.set("Content-Type", "application/json")
  return new Response(body, { ...init, headers })
}

describe("apiUrl", () => {
  it("skips empty values and encodes true as 1", () => {
    expect(
      apiUrl("/api/list", {
        path: "a b/",
        limit: 500,
        cursor: undefined,
        media: true,
        soft: false,
      })
    ).toBe("/api/list?path=a+b%2F&limit=500&media=1")
    expect(apiUrl("/api/config")).toBe("/api/config")
  })
})

describe("apiJson", () => {
  const fetchMock = vi.fn<typeof fetch>()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal("fetch", fetchMock)
    configureApi({ mode: "web", baseUrl: "", headers: () => ({}) })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("asks for JSON, sends cookies same-origin and parses the body", async () => {
    fetchMock.mockResolvedValue(
      respond(JSON.stringify({ items: [] }), { status: 200, json: true })
    )
    await expect(
      apiJson("/api/list", { query: { path: "" } })
    ).resolves.toEqual({ items: [] })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("/api/list?path=")
    expect(new Headers(init?.headers).get("Accept")).toBe("application/json")
    expect(init?.credentials).toBe("same-origin")
    expect(init?.method).toBe("GET")
  })

  it("serialises json bodies", async () => {
    fetchMock.mockResolvedValue(respond(null, { status: 204 }))
    await expect(
      apiJson("/api/mkdir", { method: "POST", json: { path: "a" } })
    ).resolves.toBeUndefined()
    const init = fetchMock.mock.calls[0][1]
    expect(init?.body).toBe('{"path":"a"}')
    expect(new Headers(init?.headers).get("Content-Type")).toBe(
      "application/json"
    )
  })

  it("maps the v2 error body", async () => {
    fetchMock.mockResolvedValue(
      respond(
        JSON.stringify({
          error: { code: "conflict", message: "Target exists" },
        }),
        { status: 409, json: true }
      )
    )
    const error = await apiJson("/api/rename", {
      method: "POST",
      json: {},
    }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({
      status: 409,
      code: "conflict",
      message: "Target exists",
    })
  })

  it("maps legacy `{ error: code }` and plain-text bodies", async () => {
    fetchMock.mockResolvedValueOnce(
      respond(JSON.stringify({ error: "expired" }), { status: 410, json: true })
    )
    await expect(apiJson("/collect/x/create")).rejects.toMatchObject({
      status: 410,
      code: "expired",
    })
    fetchMock.mockResolvedValueOnce(respond("目录不存在", { status: 404 }))
    await expect(apiJson("/api/list")).rejects.toMatchObject({
      status: 404,
      code: "not_found",
      message: "目录不存在",
    })
  })

  it("announces expired sessions unless the call expects 401", async () => {
    const listener = vi.fn()
    const stop = sessionEvents.onExpired(listener)
    fetchMock.mockResolvedValue(respond("Unauthorized", { status: 401 }))
    await expect(apiJson("/api/list")).rejects.toMatchObject({ status: 401 })
    expect(listener).toHaveBeenCalledTimes(1)
    await expect(
      apiJson("/api/auth/me", { allowUnauthorized: true })
    ).rejects.toMatchObject({ status: 401 })
    expect(listener).toHaveBeenCalledTimes(1)
    stop()
  })

  it("reports network failures as status 0", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"))
    const error = await apiJson("/api/list").catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).isNetwork).toBe(true)
  })

  it("embed mode targets the configured origin with explicit credentials", async () => {
    configureApi({
      mode: "embed",
      baseUrl: "https://drive.example.com/",
      headers: () => ({ Authorization: "Basic abc" }),
    })
    fetchMock.mockResolvedValue(respond("{}", { status: 200, json: true }))
    await apiJson("/api/config")
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("https://drive.example.com/api/config")
    expect(init?.credentials).toBe("omit")
    expect(new Headers(init?.headers).get("Authorization")).toBe("Basic abc")
  })

  it("a request's own headers win over the configured ones", async () => {
    configureApi({
      mode: "embed",
      baseUrl: "https://drive.example.com",
      headers: () => ({ Authorization: "Basic saved" }),
    })
    fetchMock.mockResolvedValue(respond("{}", { status: 200, json: true }))
    await apiJson("/api/auth/me", { headers: { Authorization: "Basic typed" } })
    const [, init] = fetchMock.mock.calls[0]
    expect(new Headers(init?.headers).get("Authorization")).toBe("Basic typed")
    expect(new Headers(init?.headers).get("Accept")).toBe("application/json")
  })
})
