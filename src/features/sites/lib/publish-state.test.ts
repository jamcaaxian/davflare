import { describe, expect, it } from "vitest"

import {
  initialPublishState,
  isInterrupted,
  publishPercent,
  publishReducer,
  type PublishEvent,
} from "./publish-state"

const run = (events: PublishEvent<string>[]) =>
  events.reduce(publishReducer<string>, initialPublishState<string>())

describe("publish state machine", () => {
  it("walks plan → copy → finish → done", () => {
    const planned = run([{ type: "start" }, { type: "planned", total: 4 }])
    expect(planned.phase).toBe("copying")
    expect(publishPercent(planned)).toBe(0)
    const half = publishReducer(planned, { type: "progress", done: 2 })
    expect(publishPercent(half)).toBe(50)
    const done = run([
      { type: "start" },
      { type: "planned", total: 4 },
      { type: "finishing" },
      { type: "done", result: "ok" },
    ])
    expect(done).toMatchObject({ phase: "done", result: "ok", done: 4 })
    expect(publishPercent(done)).toBe(100)
  })
  it("has no percentage while planning", () => {
    expect(publishPercent(run([{ type: "start" }]))).toBeNull()
  })
  it("marks failures after the plan as interrupted", () => {
    const early = run([{ type: "start" }, { type: "failed", error: "x" }])
    expect(isInterrupted(early)).toBe(false)
    const late = run([
      { type: "start" },
      { type: "planned", total: 2 },
      { type: "canceled" },
    ])
    expect(late.phase).toBe("canceled")
    expect(isInterrupted(late)).toBe(true)
  })
  it("ignores events that do not fit the phase and resets", () => {
    expect(run([{ type: "progress", done: 3 }]).phase).toBe("idle")
    expect(
      run([
        { type: "start" },
        { type: "failed", error: "x" },
        { type: "reset" },
      ]).phase
    ).toBe("idle")
  })
  it("clamps progress to the total", () => {
    const state = run([
      { type: "start" },
      { type: "planned", total: 2 },
      { type: "progress", done: 9 },
    ])
    expect(state.done).toBe(2)
  })
})
