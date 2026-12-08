import { env } from "cloudflare:workers"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ORIGIN, useFreshState } from "./test/helpers"
import { renderError } from "./app"
import { handleWebdavRequest } from "./webdav"

const lost = () => new Error("Network connection lost.")

/** A request body that fails mid-read the way workerd does when the client disconnects. */
function droppedBody(): ReadableStream<Uint8Array> {
  let sent = false
  return new ReadableStream({
    pull(controller) {
      if (sent) controller.error(lost())
      else controller.enqueue(new Uint8Array(1024))
      sent = true
    },
  })
}

function logLevels(spy: { mock: { calls: unknown[][] } }): string[] {
  return spy.mock.calls.map(
    ([line]) => (JSON.parse(String(line)) as { level: string }).level
  )
}

describe("client aborts", () => {
  useFreshState()
  afterEach(() => vi.restoreAllMocks())

  it("a lost connection is a 499 logged as info, not an unhandled 500", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined)
    const res = renderError(
      new Request(`${ORIGIN}/api/upload?path=a.bin`, { method: "PUT" }),
      lost()
    )
    expect(res.status).toBe(499)
    expect(logLevels(log)).toEqual(["info"])
  })

  it("an aborted request signal counts too", () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined)
    const controller = new AbortController()
    controller.abort()
    const request = new Request(`${ORIGIN}/api/upload`, {
      signal: controller.signal,
    })
    expect(renderError(request, new Error("stream closed")).status).toBe(499)
  })

  it("other errors stay 500 and are logged as errors", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined)
    const res = renderError(
      new Request(`${ORIGIN}/api/list`),
      new Error("boom")
    )
    expect(res.status).toBe(500)
    expect(logLevels(log)).toEqual(["error"])
  })

  it("a WebDAV PUT whose client disconnects answers 499", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined)
    const res = await handleWebdavRequest(
      new Request(`${ORIGIN}/webdav/big.bin`, {
        method: "PUT",
        body: droppedBody(),
        duplex: "half",
      } as RequestInit),
      env,
      { kind: "owner", via: "basic" }
    )
    expect(res.status).toBe(499)
    expect(logLevels(log)).not.toContain("error")
    expect(await env.BUCKET.head("big.bin")).toBeNull()
  })
})
