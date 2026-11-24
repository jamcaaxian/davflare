/**
 * The staged publishes (public directory, docs site) as a small state machine, so the dialog can
 * show where a long publish is, what a failure left behind, and offer a retry.
 *
 *   idle → planning → copying → finishing → done
 *                 ↘ failed / canceled (at any point)
 *
 * `planned` records that the server already accepted a plan: from then on the site may be
 * half-updated, and the honest advice is "publish again" (publishing is idempotent).
 */
export type PublishPhase =
  "idle" | "planning" | "copying" | "finishing" | "done" | "failed" | "canceled"

export interface PublishState<R = unknown> {
  phase: PublishPhase
  done: number
  total: number
  planned: boolean
  error: string | null
  result: R | null
}

export type PublishEvent<R = unknown> =
  | { type: "start" }
  | { type: "planned"; total: number }
  | { type: "progress"; done: number }
  | { type: "finishing" }
  | { type: "done"; result: R }
  | { type: "failed"; error: string }
  | { type: "canceled" }
  | { type: "reset" }

export function initialPublishState<R = unknown>(): PublishState<R> {
  return {
    phase: "idle",
    done: 0,
    total: 0,
    planned: false,
    error: null,
    result: null,
  }
}

export function publishReducer<R>(
  state: PublishState<R>,
  event: PublishEvent<R>
): PublishState<R> {
  switch (event.type) {
    case "start":
      return { ...initialPublishState<R>(), phase: "planning" }
    case "planned":
      return state.phase === "planning"
        ? {
            ...state,
            phase: "copying",
            planned: true,
            total: event.total,
            done: 0,
          }
        : state
    case "progress":
      return state.phase === "copying"
        ? { ...state, done: Math.min(event.done, state.total) }
        : state
    case "finishing":
      return state.phase === "copying"
        ? { ...state, phase: "finishing", done: state.total }
        : state
    case "done":
      return state.phase === "finishing" || state.phase === "copying"
        ? { ...state, phase: "done", done: state.total, result: event.result }
        : state
    case "failed":
      return isActive(state)
        ? { ...state, phase: "failed", error: event.error }
        : state
    case "canceled":
      return isActive(state) ? { ...state, phase: "canceled" } : state
    case "reset":
      return initialPublishState<R>()
  }
}

export function isActive(state: Pick<PublishState, "phase">): boolean {
  return (
    state.phase === "planning" ||
    state.phase === "copying" ||
    state.phase === "finishing"
  )
}

/** 0–100 for the progress bar; null while the total is not known yet. */
export function publishPercent(state: PublishState): number | null {
  if (state.phase === "done") return 100
  if (state.phase === "planning" || state.total <= 0) return null
  return Math.round((state.done / state.total) * 100)
}

/** The site may be half-updated: a failure or cancel after the plan was accepted. */
export function isInterrupted(state: PublishState): boolean {
  return (
    state.planned && (state.phase === "failed" || state.phase === "canceled")
  )
}
