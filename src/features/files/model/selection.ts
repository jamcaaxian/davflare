/**
 * Selection model for the file browser (pure; the page keeps it in React state).
 *
 * Finder semantics: a plain click selects only that item; ⌘/Ctrl toggles; ⇧ selects the range
 * from the anchor (⌘⇧ adds the range to the selection). Arrow keys move the focus and select the
 * target; ⇧+arrow extends from the anchor; ⌘/Ctrl+arrow moves the focus alone (Space toggles).
 */

export interface SelectionState {
  readonly selected: ReadonlySet<string>
  /** Origin of ⇧ ranges. */
  readonly anchor: string | null
  /** Keyboard focus (roving tabindex target). */
  readonly focus: string | null
}

export const EMPTY_SELECTION: SelectionState = {
  selected: new Set(),
  anchor: null,
  focus: null,
}

export interface ClickModifiers {
  /** ⌘ on macOS, Ctrl elsewhere. */
  toggle?: boolean
  /** ⇧ */
  range?: boolean
}

/** Keys from `from` to `to` inclusive, in display order. Unknown keys degrade to `[to]`. */
export function rangeKeys(
  order: readonly string[],
  from: string,
  to: string
): string[] {
  const start = order.indexOf(from)
  const end = order.indexOf(to)
  if (start < 0 || end < 0) return [to]
  return start <= end
    ? order.slice(start, end + 1)
    : order.slice(end, start + 1)
}

export function clickSelect(
  state: SelectionState,
  key: string,
  modifiers: ClickModifiers,
  order: readonly string[]
): SelectionState {
  if (modifiers.range) {
    const anchor = state.anchor ?? state.focus ?? key
    const selected = new Set(modifiers.toggle ? state.selected : [])
    for (const each of rangeKeys(order, anchor, key)) selected.add(each)
    return { selected, anchor, focus: key }
  }
  if (modifiers.toggle) return toggleKey(state, key)
  return { selected: new Set([key]), anchor: key, focus: key }
}

/** Adds or removes one key (⌘-click, Space, taps in touch selection mode). */
export function toggleKey(state: SelectionState, key: string): SelectionState {
  const selected = new Set(state.selected)
  if (selected.has(key)) selected.delete(key)
  else selected.add(key)
  return { selected, anchor: key, focus: key }
}

/** Selects one key (right-click on an unselected item, long-press). */
export function selectOnly(state: SelectionState, key: string): SelectionState {
  return { selected: new Set([key]), anchor: key, focus: key ?? state.focus }
}

export function selectAll(
  state: SelectionState,
  order: readonly string[]
): SelectionState {
  return {
    selected: new Set(order),
    anchor: state.anchor ?? order[0] ?? null,
    focus: state.focus ?? order[0] ?? null,
  }
}

/** Clears the selection but keeps the keyboard position. */
export function clearSelection(state: SelectionState): SelectionState {
  if (state.selected.size === 0 && state.anchor === null) return state
  return { selected: new Set(), anchor: null, focus: state.focus }
}

export interface MoveModifiers {
  /** ⇧: extend from the anchor. */
  range?: boolean
  /** ⌘/Ctrl: move the focus without touching the selection. */
  focusOnly?: boolean
}

/** Keyboard navigation landed on `key`. */
export function moveTo(
  state: SelectionState,
  key: string,
  modifiers: MoveModifiers,
  order: readonly string[]
): SelectionState {
  if (modifiers.focusOnly) return { ...state, focus: key }
  if (modifiers.range) {
    const anchor = state.anchor ?? state.focus ?? key
    return {
      selected: new Set(rangeKeys(order, anchor, key)),
      anchor,
      focus: key,
    }
  }
  return { selected: new Set([key]), anchor: key, focus: key }
}

/** Marquee result: hits replace the selection, or join the selection it started from. */
export function marqueeSelection(
  base: ReadonlySet<string>,
  hits: Iterable<string>,
  additive: boolean
): ReadonlySet<string> {
  const selected = new Set(additive ? base : [])
  for (const key of hits) selected.add(key)
  return selected
}

/** Drops keys that no longer exist (after a refresh, move or delete). */
export function pruneSelection(
  state: SelectionState,
  existing: ReadonlySet<string>
): SelectionState {
  let changed = false
  const selected = new Set<string>()
  for (const key of state.selected) {
    if (existing.has(key)) selected.add(key)
    else changed = true
  }
  const anchor =
    state.anchor && existing.has(state.anchor) ? state.anchor : null
  const focus = state.focus && existing.has(state.focus) ? state.focus : null
  if (!changed && anchor === state.anchor && focus === state.focus) return state
  return { selected, anchor, focus }
}

/** Selected keys in display order. */
export function orderedSelection(
  state: SelectionState,
  order: readonly string[]
): string[] {
  return order.filter((key) => state.selected.has(key))
}
