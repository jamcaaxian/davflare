import { afterEach, describe, expect, it, vi } from "vitest"

import {
  TransferEngine,
  type EngineDeps,
  type EngineEvent,
  type EngineOptions,
} from "./engine"
import type { EntryKind } from "./plan"
import { fingerprint, memoryResumeStore } from "./resume-store"
import { createTransfersStore } from "./store"
import type { TransportRequest, TransportResponse } from "./types"

const MTIME = 1_700_000_000_000

function file(name: string, size: number, type = "image/jpeg"): File {
  return new File([new Uint8Array(size)], name, { type, lastModified: MTIME })
}

function respond(
  status: number,
  body?: unknown,
  headers: Record<string, string> = {}
): TransportResponse {
  return {
    status,
    text: body === undefined ? "" : JSON.stringify(body),
    header: (name) => headers[name] ?? null,
  }
}

interface Call {
  method: string
  path: string
  query: URLSearchParams
  request: TransportRequest
}

type Handler = (
  call: Call
) => TransportResponse | undefined | Promise<TransportResponse | undefined>

/** A fake `/api/upload` that records calls and concurrency; `handler` can override any answer. */
function fakeServer(handler?: Handler) {
  const calls: Call[] = []
  let active = 0
  let maxActive = 0
  const transport = async (
    request: TransportRequest
  ): Promise<TransportResponse> => {
    const url = new URL(request.url, "http://drive.test")
    const call: Call = {
      method: request.method,
      path: url.pathname,
      query: url.searchParams,
      request,
    }
    calls.push(call)
    active++
    maxActive = Math.max(maxActive, active)
    try {
      const custom = await handler?.(call)
      if (custom) return custom
      if (request.signal.aborted)
        throw new DOMException("Aborted", "AbortError")
      const key = url.searchParams.get("path") ?? ""
      if (request.method === "POST" && url.searchParams.has("uploads"))
        return respond(201, { key, uploadId: "u-new" })
      if (request.method === "PUT") {
        const partNumber = Number(url.searchParams.get("partNumber"))
        return respond(200, { partNumber, etag: `"p${partNumber}"` })
      }
      if (request.method === "POST" && url.searchParams.has("uploadId")) {
        return respond(200, { key, size: 0, etag: '"complete"' })
      }
      if (request.method === "DELETE") return respond(204)
      const name = decodeURIComponent(request.headers["X-File-Name"] ?? "")
      return respond(201, {
        key: `${key}${name}`,
        name,
        size: (request.body as Blob).size,
        path: key || "/",
        overwritten: false,
      })
    } finally {
      active--
    }
  }
  return {
    transport,
    calls,
    get maxActive() {
      return maxActive
    },
  }
}

function deferred<T = void>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

const engines: TransferEngine[] = []
afterEach(() => {
  for (const engine of engines.splice(0)) engine.dispose()
})

function setup(
  transport: EngineDeps["transport"],
  deps: Partial<EngineDeps> = {},
  options: Partial<EngineOptions> = {}
) {
  const store = createTransfersStore()
  const sleep = vi.fn(async (_ms: number, _signal: AbortSignal) => {})
  const engine = new TransferEngine(
    store,
    {
      transport,
      url: (path, query = {}) => {
        const search = new URLSearchParams()
        for (const [name, value] of Object.entries(query)) {
          if (value === undefined || value === false) continue
          search.set(name, value === true ? "1" : String(value))
        }
        return `${path}?${search}`
      },
      headers: () => ({}),
      listChildren: async () => new Map(),
      statEtag: async () => '"stat-etag"',
      resumeStore: memoryResumeStore(),
      now: () => Date.now(),
      random: () => 0.5,
      sleep,
      isOnline: () => true,
      ...deps,
    },
    { flushIntervalMs: 1, multipartThreshold: 10, partSize: 4, ...options }
  )
  engines.push(engine)
  const events: EngineEvent[] = []
  engine.on((event) => events.push(event))
  const settled = () =>
    new Promise<void>((resolve) => {
      const off = engine.on((event) => {
        if (event.type === "batch-settled") {
          off()
          resolve()
        }
      })
    })
  const statuses = () => {
    engine.flush()
    const { order, tasks } = store.getState()
    return order.map((id) => tasks[id].status)
  }
  return { engine, store, sleep, events, settled, statuses }
}

describe("single uploads", () => {
  it("sends one request per small file with name, mtime and folder, then reports the stored object", async () => {
    const server = fakeServer()
    const { engine, events, settled, statuses } = setup(server.transport)
    const done = settled()
    await engine.enqueueUploads({
      folder: "Photos",
      files: [file("日落.jpg", 5), file("b.jpg", 3)],
    })
    await done

    expect(statuses()).toEqual(["completed", "completed"])
    const first = server.calls[0]
    expect(first.method).toBe("POST")
    expect(first.query.get("path")).toBe("Photos/")
    expect(first.query.has("overwrite")).toBe(false)
    expect(first.request.headers["X-File-Name"]).toBe(
      encodeURIComponent("日落.jpg")
    )
    expect(first.request.headers["X-File-Mtime"]).toBe(String(MTIME))
    expect(first.request.headers["Content-Type"]).toBe("image/jpeg")
    const uploaded = events.filter((event) => event.type === "uploaded")
    expect(uploaded).toHaveLength(2)
    // the single-upload response has no etag, so the engine looked it up
    expect(uploaded[0]).toMatchObject({
      key: "Photos/日落.jpg",
      etag: '"stat-etag"',
      size: 5,
    })
  })

  it("uploads to the root with an empty path", async () => {
    const server = fakeServer()
    const { engine, settled } = setup(server.transport)
    const done = settled()
    await engine.enqueueUploads({
      folder: "",
      files: [file("a.txt", 1, "text/plain")],
    })
    await done
    expect(server.calls[0].query.get("path")).toBe("")
  })
})

describe("scheduling", () => {
  it("never exceeds the request limit", async () => {
    const gate = deferred()
    const server = fakeServer(async () => {
      await gate.promise
      return undefined
    })
    const { engine, settled } = setup(
      server.transport,
      {},
      { maxRequests: 2, maxBytes: 1000, multipartThreshold: 1000 }
    )
    const done = settled()
    await engine.enqueueUploads({
      folder: "",
      files: Array.from({ length: 6 }, (_, i) => file(`${i}.jpg`, 2)),
    })
    await vi.waitFor(() => expect(server.calls.length).toBe(2))
    gate.resolve()
    await done
    expect(server.maxActive).toBe(2)
    expect(server.calls).toHaveLength(6)
  })

  it("keeps the bytes in flight under the budget", async () => {
    const server = fakeServer(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      return undefined
    })
    const { engine, settled } = setup(
      server.transport,
      {},
      { maxRequests: 6, maxBytes: 10, multipartThreshold: 1000 }
    )
    const done = settled()
    await engine.enqueueUploads({
      folder: "",
      files: Array.from({ length: 4 }, (_, i) => file(`${i}.jpg`, 6)),
    })
    await done
    // 6 + 6 > 10, so the four 6-byte uploads ran one at a time
    expect(server.maxActive).toBe(1)
  })
})

describe("multipart", () => {
  it("splits large files, runs up to three parts at once and completes with ordered parts", async () => {
    const server = fakeServer(async (call) => {
      if (call.method === "PUT")
        await new Promise((resolve) => setTimeout(resolve, 2))
      return undefined
    })
    const { engine, events, settled } = setup(server.transport)
    const done = settled()
    await engine.enqueueUploads({
      folder: "v",
      files: [file("movie.mov", 22, "video/quicktime")],
    })
    await done

    expect(server.calls[0].query.has("uploads")).toBe(true)
    expect(server.calls[0].request.headers["X-File-Mtime"]).toBe(String(MTIME))
    const parts = server.calls.filter((call) => call.method === "PUT")
    expect(parts.map((call) => (call.request.body as Blob).size)).toEqual([
      4, 4, 4, 4, 4, 2,
    ])
    expect(server.maxActive).toBeLessThanOrEqual(3)
    const complete = server.calls.at(-1)!
    expect(complete.query.get("uploadId")).toBe("u-new")
    expect(
      JSON.parse(complete.request.body as string).parts.map(
        (part: { partNumber: number }) => part.partNumber
      )
    ).toEqual([1, 2, 3, 4, 5, 6])
    expect(events.find((event) => event.type === "uploaded")).toMatchObject({
      key: "v/movie.mov",
      etag: '"complete"',
    })
  })

  it("resumes a paused upload without re-sending finished parts", async () => {
    const hold = deferred()
    let holding = true
    const server = fakeServer(async (call) => {
      if (
        call.method === "PUT" &&
        call.query.get("partNumber") === "3" &&
        holding
      ) {
        await hold.promise
        throw new DOMException("Aborted", "AbortError")
      }
      return undefined
    })
    const { engine, store, settled, statuses } = setup(
      server.transport,
      {},
      { partConcurrency: 1 }
    )
    const done = settled()
    await engine.enqueueUploads({
      folder: "",
      files: [file("big.bin", 16, "application/octet-stream")],
    })
    await vi.waitFor(() =>
      expect(
        server.calls.some((call) => call.query.get("partNumber") === "3")
      ).toBe(true)
    )

    const id =
      store.getState().order[0] ?? (engine.flush(), store.getState().order[0])
    engine.pause(id)
    holding = false
    hold.resolve()
    expect(statuses()).toEqual(["paused"])

    engine.resume(id)
    await done
    const sentParts = server.calls
      .filter((call) => call.method === "PUT")
      .map((call) => call.query.get("partNumber"))
    expect(sentParts).toEqual(["1", "2", "3", "3", "4"])
    expect(
      server.calls.filter((call) => call.query.has("uploads"))
    ).toHaveLength(1)
  })

  it("continues from the resume store and restarts when the server dropped the upload", async () => {
    const resumeStore = memoryResumeStore()
    const big = file("big.bin", 12, "application/octet-stream")
    await resumeStore.put({
      fingerprint: fingerprint("big.bin", big),
      key: "big.bin",
      uploadId: "u-old",
      partSize: 4,
      size: 12,
      parts: [[1, '"p1"']],
      updatedAt: Date.now(),
    })
    const server = fakeServer((call) =>
      call.method === "PUT" && call.query.get("uploadId") === "u-old"
        ? respond(404, {
            error: { code: "upload_not_found", message: "Upload not found" },
          })
        : undefined
    )
    const { engine, settled } = setup(server.transport, { resumeStore })
    const done = settled()
    await engine.enqueueUploads({ folder: "", files: [big] })
    await done

    expect(
      server.calls.filter((call) => call.query.has("uploads"))
    ).toHaveLength(1)
    const complete = server.calls.at(-1)!
    expect(complete.query.get("uploadId")).toBe("u-new")
    expect(await resumeStore.get(fingerprint("big.bin", big))).toBeNull()
  })

  it("skips parts the resume store already has", async () => {
    const resumeStore = memoryResumeStore()
    const big = file("big.bin", 12, "application/octet-stream")
    await resumeStore.put({
      fingerprint: fingerprint("big.bin", big),
      key: "big.bin",
      uploadId: "u-old",
      partSize: 4,
      size: 12,
      parts: [
        [1, '"p1"'],
        [2, '"p2"'],
      ],
      updatedAt: Date.now(),
    })
    const server = fakeServer()
    const { engine, settled } = setup(server.transport, { resumeStore })
    const done = settled()
    await engine.enqueueUploads({ folder: "", files: [big] })
    await done
    expect(
      server.calls.map(
        (call) => `${call.method} ${call.query.get("partNumber") ?? ""}`
      )
    ).toEqual(["PUT 3", "POST "])
  })
})

describe("retries", () => {
  it("backs off on transient failures and honours Retry-After", async () => {
    let attempt = 0
    const server = fakeServer(() => {
      attempt++
      if (attempt === 1)
        return respond(503, { error: { code: "internal", message: "busy" } })
      if (attempt === 2)
        return respond(
          429,
          { error: { code: "rate_limited", message: "slow down" } },
          { "Retry-After": "2" }
        )
      return undefined
    })
    const { engine, sleep, settled, statuses } = setup(
      server.transport,
      {},
      { multipartThreshold: 1000 }
    )
    const done = settled()
    await engine.enqueueUploads({ folder: "", files: [file("a.jpg", 1)] })
    await done
    expect(statuses()).toEqual(["completed"])
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([1000, 2000])
  })

  it("fails client errors immediately and succeeds on a manual retry", async () => {
    let attempt = 0
    const server = fakeServer(() => {
      attempt++
      return attempt === 1
        ? respond(413, {
            error: { code: "payload_too_large", message: "Too large" },
          })
        : undefined
    })
    const { engine, store, sleep, events, settled, statuses } = setup(
      server.transport,
      {},
      { multipartThreshold: 1000 }
    )
    let done = settled()
    await engine.enqueueUploads({ folder: "", files: [file("a.jpg", 1)] })
    await done
    expect(statuses()).toEqual(["failed"])
    expect(sleep).not.toHaveBeenCalled()
    const id = store.getState().order[0]
    expect(store.getState().tasks[id].error).toMatchObject({
      code: "payload_too_large",
      message: "Too large",
      status: 413,
    })
    expect(events.some((event) => event.type === "failed")).toBe(true)

    done = settled()
    engine.retry(id)
    await done
    expect(statuses()).toEqual(["completed"])
  })

  it("waits for the network while offline without spending retries", async () => {
    let online = false
    const server = fakeServer()
    const { engine, settled } = setup(
      server.transport,
      { isOnline: () => online },
      { multipartThreshold: 1000 }
    )
    const done = settled()
    await engine.enqueueUploads({ folder: "", files: [file("a.jpg", 1)] })
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(server.calls).toHaveLength(0)
    online = true
    engine.setOnline(true)
    await done
    expect(server.calls).toHaveLength(1)
  })

  it("pauses everything when the session expires", async () => {
    const server = fakeServer(() =>
      respond(401, { error: { code: "unauthorized", message: "Unauthorized" } })
    )
    const { engine, events, statuses } = setup(
      server.transport,
      {},
      { multipartThreshold: 1000, maxActiveUploads: 1 }
    )
    await engine.enqueueUploads({
      folder: "",
      files: [file("a.jpg", 1), file("b.jpg", 1)],
    })
    await vi.waitFor(() =>
      expect(events.some((event) => event.type === "session-expired")).toBe(
        true
      )
    )
    expect(statuses()).toEqual(["paused", "paused"])
  })
})

describe("controls", () => {
  it("cancels an in-flight multipart upload and aborts it on the server", async () => {
    const hold = deferred()
    const server = fakeServer(async (call) => {
      if (call.method === "PUT") {
        await hold.promise
        throw new DOMException("Aborted", "AbortError")
      }
      return undefined
    })
    const { engine, store, settled, statuses } = setup(server.transport)
    const done = settled()
    await engine.enqueueUploads({
      folder: "",
      files: [file("big.bin", 12, "application/octet-stream")],
    })
    await vi.waitFor(() =>
      expect(server.calls.some((call) => call.method === "PUT")).toBe(true)
    )
    engine.flush()
    engine.cancel(store.getState().order[0])
    hold.resolve()
    await done
    expect(statuses()).toEqual(["canceled"])
    const abort = server.calls.find((call) => call.method === "DELETE")
    expect(abort?.query.get("uploadId")).toBe("u-new")
  })

  it("pauses and resumes everything, and clears finished tasks", async () => {
    const hold = deferred()
    const server = fakeServer(async () => {
      await hold.promise
      return undefined
    })
    const { engine, store, settled, statuses } = setup(
      server.transport,
      {},
      { multipartThreshold: 1000, maxActiveUploads: 1 }
    )
    const done = settled()
    await engine.enqueueUploads({
      folder: "",
      files: [file("a.jpg", 1), file("b.jpg", 1)],
    })
    await vi.waitFor(() => expect(server.calls).toHaveLength(1))
    engine.pauseAll()
    expect(statuses()).toEqual(["paused", "paused"])
    hold.resolve()
    engine.resumeAll()
    await done
    expect(statuses()).toEqual(["completed", "completed"])
    engine.clearFinished()
    engine.flush()
    expect(store.getState().order).toEqual([])
    expect(store.getState().summary.total).toBe(0)
  })
})

describe("conflicts", () => {
  it("asks once per conflicting name, honours 'apply to all', and plans the keys accordingly", async () => {
    const existing = new Map<string, EntryKind>([
      ["a.jpg", "file"],
      ["Trip", "folder"],
      ["c.jpg", "file"],
    ])
    const asked: string[] = []
    const server = fakeServer()
    const { engine, settled } = setup(
      server.transport,
      {
        listChildren: async () => existing,
        resolveConflict: async (conflict) => {
          asked.push(conflict.name)
          return conflict.name === "a.jpg"
            ? { choice: "replace", applyToAll: false }
            : { choice: "keepBoth", applyToAll: true }
        },
      },
      { multipartThreshold: 1000 }
    )
    const done = settled()
    await engine.enqueueUploads({
      folder: "",
      files: [
        file("a.jpg", 1),
        file("x.jpg", 1),
        file("c.jpg", 1),
        file("new.jpg", 1),
      ],
      relativePaths: ["a.jpg", "Trip/x.jpg", "c.jpg", "new.jpg"],
    })
    await done
    expect(asked).toEqual(["a.jpg", "Trip"])
    const sent = server.calls.map((call) => [
      `${call.query.get("path")}${decodeURIComponent(call.request.headers["X-File-Name"] ?? "")}`,
      call.query.get("overwrite"),
    ])
    expect(sent).toEqual([
      ["a.jpg", "1"],
      ["Trip (2)/x.jpg", null],
      ["c (2).jpg", null],
      ["new.jpg", null],
    ])
  })

  it("cancels the whole upload when the user dismisses the question", async () => {
    const server = fakeServer()
    const { engine } = setup(server.transport, {
      listChildren: async () => new Map([["a.jpg", "file" as const]]),
      resolveConflict: async () => null,
    })
    expect(
      await engine.enqueueUploads({ folder: "", files: [file("a.jpg", 1)] })
    ).toBeNull()
    expect(server.calls).toHaveLength(0)
  })

  it("treats uploads still in flight to the same folder as taken", async () => {
    const hold = deferred()
    const server = fakeServer(async () => {
      await hold.promise
      return undefined
    })
    const asked: string[] = []
    const { engine } = setup(
      server.transport,
      {
        resolveConflict: async (conflict) => {
          asked.push(conflict.name)
          return { choice: "skip", applyToAll: true }
        },
      },
      { multipartThreshold: 1000 }
    )
    await engine.enqueueUploads({ folder: "p", files: [file("a.jpg", 1)] })
    const second = await engine.enqueueUploads({
      folder: "p",
      files: [file("a.jpg", 1)],
    })
    expect(asked).toEqual(["a.jpg"])
    expect(second).toMatchObject({ total: 0, skipped: 1 })
    hold.resolve()
  })
})
