import { describe, expect, it } from "vitest"

import {
  applyConflictDecisions,
  detectConflicts,
  planUploads,
  type EntryKind,
} from "./plan"
import { RequestPool } from "./pool"
import { backoffDelay, isRetryableStatus, parseRetryAfter } from "./retry"
import { estimateSeconds, SpeedMeter } from "./speed"
import { computeSummary } from "./store"
import type { TransferView } from "./types"

const file = (name: string, size = 1, webkitRelativePath?: string) => {
  const value = new File([new Uint8Array(size)], name)
  if (webkitRelativePath)
    Object.defineProperty(value, "webkitRelativePath", {
      value: webkitRelativePath,
    })
  return value
}

describe("retry policy", () => {
  it("grows exponentially with bounded jitter and a cap", () => {
    expect(backoffDelay(1, () => 0)).toBe(700)
    expect(backoffDelay(1, () => 1)).toBe(1300)
    expect(backoffDelay(3, () => 0.5)).toBe(4000)
    expect(backoffDelay(20, () => 0.5)).toBe(30_000)
  })

  it("reads Retry-After seconds and dates, capped at five minutes", () => {
    expect(parseRetryAfter("2")).toBe(2000)
    expect(parseRetryAfter("100000")).toBe(300_000)
    expect(parseRetryAfter(new Date(10_000).toUTCString(), 4_000)).toBe(6_000)
    expect(parseRetryAfter("soon")).toBeNull()
    expect(parseRetryAfter(null)).toBeNull()
  })

  it("retries only transient statuses", () => {
    for (const status of [0, 408, 429, 500, 503])
      expect(isRetryableStatus(status)).toBe(true)
    for (const status of [400, 401, 403, 404, 409, 413])
      expect(isRetryableStatus(status)).toBe(false)
  })
})

describe("speed and ETA", () => {
  it("converges on a steady rate and estimates the remaining time", () => {
    const meter = new SpeedMeter(1)
    for (let second = 0; second <= 10; second++)
      meter.sample(second * 1_000_000, second * 1000)
    expect(meter.speed).toBeCloseTo(1_000_000, -3)
    expect(estimateSeconds(5_000_000, meter.speed)).toBe(5)
    expect(estimateSeconds(10, 0)).toBeNull()
    expect(estimateSeconds(0, 0)).toBe(0)
  })

  it("decays when progress stalls", () => {
    const meter = new SpeedMeter(1)
    meter.sample(0, 0)
    meter.sample(1_000_000, 1000)
    const before = meter.speed
    meter.sample(1_000_000, 3000)
    expect(meter.speed).toBeLessThan(before / 2)
  })
})

describe("request pool", () => {
  it("limits requests and bytes in flight, but never starves an oversized request", async () => {
    const pool = new RequestPool({ maxRequests: 2, maxBytes: 10 })
    const big = await pool.acquire(50)
    expect(pool.stats.activeBytes).toBe(50)
    let second = false
    const pending = pool.acquire(1).then((release) => {
      second = true
      return release
    })
    await Promise.resolve()
    expect(second).toBe(false)
    big()
    const release = await pending
    expect(second).toBe(true)
    const third = await pool.acquire(9)
    expect(pool.stats).toMatchObject({ active: 2, activeBytes: 10 })
    release()
    third()
  })

  it("lets small requests pass a blocked large one and drops aborted waiters", async () => {
    const pool = new RequestPool({ maxRequests: 3, maxBytes: 10 })
    const held = await pool.acquire(8)
    const controller = new AbortController()
    const blocked = pool.acquire(8, controller.signal)
    const small = await pool.acquire(2)
    expect(pool.stats).toMatchObject({ active: 2, waiting: 1 })
    controller.abort()
    await expect(blocked).rejects.toMatchObject({ name: "AbortError" })
    expect(pool.stats.waiting).toBe(0)
    small()
    held()
  })

  it("holds admissions while offline", async () => {
    const pool = new RequestPool({ maxRequests: 1, maxBytes: 10 })
    pool.setHeld(true)
    let admitted = false
    const waiting = pool.acquire(1).then((release) => {
      admitted = true
      release()
    })
    await Promise.resolve()
    expect(admitted).toBe(false)
    pool.setHeld(false)
    await waiting
    expect(admitted).toBe(true)
  })
})

describe("upload planning and conflicts", () => {
  it("maps relative paths below the folder and renames duplicates within a batch", () => {
    const { planned, rejected } = planUploads(
      "Photos",
      [
        file("a.jpg"),
        file("b.jpg", 1, "Trip/b.jpg"),
        file("a.jpg"),
        file("x"),
        file("y"),
      ],
      [
        undefined,
        undefined,
        undefined,
        "../escape",
        "_$flaredrive$/config.json",
      ]
    )
    expect(planned.map((upload) => upload.key)).toEqual([
      "Photos/a.jpg",
      "Photos/Trip/b.jpg",
      "Photos/a (2).jpg",
    ])
    // `..` escapes and nested internal trees are both refused
    expect(rejected).toHaveLength(2)
  })

  it("rejects the internal tree at the root", () => {
    const { planned, rejected } = planUploads(
      "",
      [file("c.json")],
      ["_$flaredrive$/c.json"]
    )
    expect(planned).toHaveLength(0)
    expect(rejected).toHaveLength(1)
  })

  it("groups conflicts by top-level name and applies replace / keep both / skip", () => {
    const existing = new Map<string, EntryKind>([
      ["a.jpg", "file"],
      ["Trip", "folder"],
      ["Notes", "file"],
      ["skip.png", "file"],
    ])
    const { planned } = planUploads(
      "p",
      [
        file("a.jpg"),
        file("1.jpg"),
        file("2.jpg"),
        file("n.md"),
        file("skip.png"),
        file("new.jpg"),
      ],
      ["a.jpg", "Trip/1.jpg", "Trip/2.jpg", "Notes/n.md", "skip.png", "new.jpg"]
    )
    const conflicts = detectConflicts(planned, existing)
    expect(conflicts).toEqual([
      { name: "a.jpg", incoming: "file", existing: "file", files: 1 },
      { name: "Trip", incoming: "folder", existing: "folder", files: 2 },
      { name: "Notes", incoming: "folder", existing: "file", files: 1 },
      { name: "skip.png", incoming: "file", existing: "file", files: 1 },
    ])
    const result = applyConflictDecisions(
      "p",
      planned,
      conflicts,
      new Map([
        ["a.jpg", "replace"],
        ["Trip", "replace"],
        ["Notes", "replace"],
        ["skip.png", "skip"],
      ]),
      existing
    )
    expect(result.map(({ key, overwrite }) => [key, overwrite])).toEqual([
      ["p/a.jpg", true],
      ["p/Trip/1.jpg", true],
      ["p/Trip/2.jpg", true],
      // a folder cannot replace a file: keep both
      ["p/Notes (2)/n.md", false],
      ["p/new.jpg", false],
    ])
  })

  it("keeps both by renaming the incoming entry once per name", () => {
    const existing = new Map<string, EntryKind>([["Trip", "folder"]])
    const { planned } = planUploads(
      "",
      [file("1"), file("2")],
      ["Trip/1", "Trip/2"]
    )
    const result = applyConflictDecisions(
      "",
      planned,
      detectConflicts(planned, existing),
      new Map(),
      existing
    )
    expect(result.map((upload) => upload.key)).toEqual([
      "Trip (2)/1",
      "Trip (2)/2",
    ])
  })
})

describe("summary", () => {
  const view = (patch: Partial<TransferView>): TransferView => ({
    id: patch.id ?? "x",
    kind: "upload",
    mode: "single",
    name: "n",
    key: "k",
    folder: "",
    status: "queued",
    bytesTotal: 100,
    bytesDone: 0,
    speed: 0,
    eta: null,
    contentType: "",
    hasLocalFile: true,
    retries: 0,
    batchId: "b1",
    createdAt: 0,
    ...patch,
  })

  it("measures progress across the whole active batch so it never moves backwards", () => {
    const tasks = {
      a: view({ id: "a", status: "completed", bytesDone: 100 }),
      b: view({ id: "b", status: "running", bytesDone: 50, speed: 10 }),
      c: view({ id: "c", status: "queued" }),
      d: view({ id: "d", status: "completed", bytesDone: 100, batchId: "old" }),
      e: view({ id: "e", status: "failed", batchId: "old" }),
    }
    const summary = computeSummary(Object.keys(tasks), tasks)
    expect(summary).toMatchObject({
      pending: 2,
      running: 1,
      failed: 1,
      completed: 2,
      total: 5,
      speed: 10,
    })
    expect(summary.progress).toBeCloseTo(0.5)
    expect(summary.eta).toBe(15)
  })

  it("reports no progress when nothing is pending", () => {
    const tasks = { a: view({ id: "a", status: "completed", bytesDone: 100 }) }
    expect(computeSummary(["a"], tasks)).toMatchObject({
      pending: 0,
      progress: null,
      eta: null,
    })
  })
})
