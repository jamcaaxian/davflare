/**
 * Two-dimensional keyboard navigation over what is on screen: rows of keys, each row knowing how
 * many columns its section has (folder chips and file tiles use different column counts).
 */

export interface NavRow {
  keys: readonly string[]
  /** Column capacity of the row's section (a short last row still maps columns proportionally). */
  columns: number
  /** Horizontal centre of each key in px, when known (justified rows of different widths). */
  centers?: readonly number[]
}

export type NavKey =
  "left" | "right" | "up" | "down" | "home" | "end" | "pageUp" | "pageDown"

export const NAV_KEYS: Record<string, NavKey> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
  Home: "home",
  End: "end",
  PageUp: "pageUp",
  PageDown: "pageDown",
}

function locate(
  layout: readonly NavRow[],
  key: string
): { row: number; col: number } | null {
  for (let row = 0; row < layout.length; row++) {
    const col = layout[row].keys.indexOf(key)
    if (col >= 0) return { row, col }
  }
  return null
}

/** Column in `target` under the horizontal centre of `col` in `source`. */
function mapColumn(source: NavRow, col: number, target: NavRow): number {
  const from = source.centers?.[col]
  if (from !== undefined && target.centers?.length === target.keys.length) {
    let best = 0
    for (let i = 1; i < target.centers.length; i++) {
      if (
        Math.abs(target.centers[i] - from) <
        Math.abs(target.centers[best] - from)
      )
        best = i
    }
    return best
  }
  const fraction = (col + 0.5) / Math.max(1, source.columns)
  const mapped = Math.floor(fraction * Math.max(1, target.columns))
  return Math.max(0, Math.min(target.keys.length - 1, mapped))
}

/**
 * The key focused after pressing `key`. Without a current focus every key lands on the first item
 * (End on the last). Movement clamps at the edges; left/right walk the reading order across rows.
 */
export function navigateGrid(
  layout: readonly NavRow[],
  focus: string | null,
  key: NavKey,
  pageRows = 5
): string | null {
  const rows = layout.filter((row) => row.keys.length > 0)
  if (rows.length === 0) return null
  const flat = rows.flatMap((row) => row.keys)
  const first = flat[0]
  const last = flat[flat.length - 1]
  const position = focus ? locate(rows, focus) : null
  if (!position) return key === "end" ? last : first

  switch (key) {
    case "home":
      return first
    case "end":
      return last
    case "left":
    case "right": {
      const index = flat.indexOf(focus as string) + (key === "right" ? 1 : -1)
      return flat[Math.max(0, Math.min(flat.length - 1, index))]
    }
    case "up":
    case "down":
    case "pageUp":
    case "pageDown": {
      const step =
        key === "up"
          ? -1
          : key === "down"
            ? 1
            : key === "pageUp"
              ? -pageRows
              : pageRows
      const targetRow = Math.max(
        0,
        Math.min(rows.length - 1, position.row + step)
      )
      if (targetRow === position.row) {
        // Paging past the edge goes to the very first/last item, like a list.
        if (key === "pageUp") return first
        if (key === "pageDown") return last
        return focus
      }
      return rows[targetRow].keys[
        mapColumn(rows[position.row], position.col, rows[targetRow])
      ]
    }
  }
}

/** A single-column layout (list view). */
export function listLayout(keys: readonly string[]): NavRow[] {
  return keys.map((key) => ({ keys: [key], columns: 1 }))
}

/** Evenly chunked rows (photos view, where only an estimate of the columns is known). */
export function chunkLayout(
  keys: readonly string[],
  columns: number
): NavRow[] {
  const size = Math.max(1, columns)
  const rows: NavRow[] = []
  for (let i = 0; i < keys.length; i += size)
    rows.push({ keys: keys.slice(i, i + size), columns: size })
  return rows
}

/**
 * Layout for a virtualised view whose rows are only known where they are mounted (the justified
 * photo wall): the mounted rows as they are, the keys before and after them in estimated rows.
 * Mounted rows that do not line up with `keys` (stale DOM) fall back to the estimate entirely.
 */
export function mergeMountedRows(
  keys: readonly string[],
  mounted: readonly NavRow[],
  estimatedColumns: number
): NavRow[] {
  const rows = mounted.filter((row) => row.keys.length > 0)
  if (rows.length === 0) return chunkLayout(keys, estimatedColumns)
  const start = keys.indexOf(rows[0].keys[0])
  const flat = rows.flatMap((row) => row.keys)
  const contiguous =
    start >= 0 && flat.every((key, index) => keys[start + index] === key)
  if (!contiguous) return chunkLayout(keys, estimatedColumns)
  const end = start + flat.length
  return [
    ...chunkLayout(keys.slice(0, start), estimatedColumns),
    ...rows,
    ...chunkLayout(keys.slice(end), estimatedColumns),
  ]
}

/**
 * Type-ahead: the first key (after the current one, wrapping) whose name starts with `query`,
 * case- and accent-insensitive.
 */
export function typeAheadMatch(
  entries: readonly { key: string; name: string }[],
  query: string,
  from: string | null,
  locale: string
): string | null {
  if (!query) return null
  const collator = new Intl.Collator(locale, {
    sensitivity: "base",
    usage: "search",
  })
  const matches = (name: string) =>
    name.length >= query.length &&
    collator.compare(name.slice(0, query.length), query) === 0
  const start = from ? entries.findIndex((entry) => entry.key === from) : -1
  // A repeated single character cycles through matches; a longer query sticks to the current one.
  const offset = query.length === 1 ? 1 : 0
  for (let i = 0; i < entries.length; i++) {
    const entry =
      entries[(start + offset + i + entries.length) % entries.length]
    if (entry && matches(entry.name)) return entry.key
  }
  return null
}
