import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { TransferHttpError } from "./errors"
import { isRetryableStatus } from "./retry"
import { STALL_TIMEOUT_MS, xhrTransport } from "./xhr"

/** Just enough XMLHttpRequest for the transport: listeners, abort, and a hook to drive events. */
class FakeXhr {
  static last: FakeXhr | null = null
  readonly upload = new EventTarget()
  private readonly events = new EventTarget()
  status = 0
  responseText = ""
  constructor() {
    FakeXhr.last = this
  }
  open() {}
  setRequestHeader() {}
  send() {}
  getResponseHeader() {
    return null
  }
  addEventListener(type: string, listener: EventListener) {
    this.events.addEventListener(type, listener)
  }
  abort() {
    this.events.dispatchEvent(new Event("abort"))
  }
  progress(loaded: number) {
    this.upload.dispatchEvent(Object.assign(new Event("progress"), { loaded }))
  }
  finish(status: number) {
    this.status = status
    this.events.dispatchEvent(new Event("load"))
  }
}

function send(signal = new AbortController().signal) {
  return xhrTransport({
    method: "PUT",
    url: "/api/upload",
    headers: {},
    body: null,
    signal,
    onProgress: vi.fn(),
  })
}

describe("xhrTransport stall watchdog", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it("aborts a request that moves nothing for a minute, as a retryable timeout", async () => {
    const result = send().catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(STALL_TIMEOUT_MS + 5_000)
    const error = await result
    expect(error).toBeInstanceOf(TransferHttpError)
    expect(error).toMatchObject({ status: 0, code: "timeout" })
    expect(isRetryableStatus((error as TransferHttpError).status)).toBe(true)
  })

  it("lets a slow upload run as long as bytes keep moving", async () => {
    const result = send()
    for (let i = 1; i <= 6; i++) {
      await vi.advanceTimersByTimeAsync(STALL_TIMEOUT_MS / 2)
      FakeXhr.last!.progress(i * 1024)
    }
    FakeXhr.last!.finish(200)
    await expect(result).resolves.toMatchObject({ status: 200 })
  })

  it("keeps a user cancel an abort, not a timeout", async () => {
    const controller = new AbortController()
    const result = send(controller.signal).catch((error: unknown) => error)
    controller.abort()
    const error = await result
    expect(error).not.toBeInstanceOf(TransferHttpError)
    expect((error as Error).name).toBe("AbortError")
  })
})
