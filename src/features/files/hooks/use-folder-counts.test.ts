import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { COUNTS_BATCH, createCountsBatcher } from "./use-folder-counts"

describe("folder counts batcher", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("collects one tick of requests into batches of at most 100 paths", async () => {
    const calls: string[][] = []
    const batcher = createCountsBatcher(async (paths) => {
      calls.push(paths)
      return Object.fromEntries(paths.map((path) => [path, path.length]))
    })
    const keys = Array.from({ length: 250 }, (_, index) => `folder-${index}`)
    const results = Promise.all(
      [...keys, "folder-1"].map((key) => batcher.load(key))
    )
    await vi.runAllTimersAsync()
    expect(calls.map((call) => call.length)).toEqual([
      COUNTS_BATCH,
      COUNTS_BATCH,
      50,
    ])
    // Duplicates share one request and one answer.
    expect(calls.flat().filter((key) => key === "folder-1")).toHaveLength(1)
    const values = await results
    expect(values[0]).toBe("folder-0".length)
    expect(values[values.length - 1]).toBe("folder-1".length)
  })

  it("reports folders the server skipped as null and failures as errors", async () => {
    let fail = false
    const batcher = createCountsBatcher(async (paths) => {
      if (fail) throw new Error("offline")
      return { [paths[0]]: 3 }
    })
    const both = Promise.all([batcher.load("a"), batcher.load("b")])
    await vi.runAllTimersAsync()
    expect(await both).toEqual([3, null])

    fail = true
    const failing = batcher.load("c")
    const assertion = expect(failing).rejects.toThrow("offline")
    await vi.runAllTimersAsync()
    await assertion
  })
})
