/**
 * Justified rows: every row fills the container width exactly and keeps each photo's aspect ratio,
 * so rows differ slightly in height around a target. When a row overflows, the photo that overflowed
 * it either joins it or starts the next row — whichever lands closer to the target height (this keeps
 * a panorama from squashing a whole row). The last row is not stretched.
 */
export interface JustifyOptions {
  /** Container width in px. */
  width: number
  targetHeight: number
  gap: number
  /** Layout clamps aspect ratios into this range (extreme panoramas/slivers are cropped a little). */
  minAspect?: number
  maxAspect?: number
}

export interface JustifiedRow {
  /** Index of the first item in the row. */
  start: number
  /** Index after the last item. */
  end: number
  /** Integer row height in px. */
  height: number
  /** Integer item widths; with the gaps they add up to the container width (an unfilled last row is shorter). */
  widths: number[]
}

const DEFAULT_MIN_ASPECT = 0.5
const DEFAULT_MAX_ASPECT = 3

function distance(height: number, target: number): number {
  return Math.abs(Math.log(height / target))
}

export function justify(
  aspects: readonly number[],
  options: JustifyOptions
): JustifiedRow[] {
  const { width, targetHeight, gap } = options
  const minAspect = options.minAspect ?? DEFAULT_MIN_ASPECT
  const maxAspect = options.maxAspect ?? DEFAULT_MAX_ASPECT
  if (width <= 0 || aspects.length === 0) return []

  const clamped = aspects.map((aspect) =>
    Number.isFinite(aspect) && aspect > 0
      ? Math.min(maxAspect, Math.max(minAspect, aspect))
      : 1
  )
  const rows: JustifiedRow[] = []

  const pushRow = (
    start: number,
    end: number,
    height: number,
    fill: boolean
  ) => {
    const rowHeight = Math.max(1, Math.round(height))
    const widths = clamped
      .slice(start, end)
      .map((aspect) => Math.max(1, Math.round(aspect * height)))
    if (fill) {
      const target = width - gap * (end - start - 1)
      widths[widths.length - 1]! +=
        target - widths.reduce((total, w) => total + w, 0)
    }
    rows.push({ start, end, height: rowHeight, widths })
  }

  let start = 0
  let sum = 0
  for (let i = 0; i < clamped.length; i++) {
    const aspect = clamped[i]!
    const count = i - start + 1
    const heightWith = (width - gap * (count - 1)) / (sum + aspect)
    if (heightWith > targetHeight) {
      sum += aspect
      continue
    }
    if (count > 1) {
      const heightWithout = (width - gap * (count - 2)) / sum
      if (
        distance(heightWithout, targetHeight) <
        distance(heightWith, targetHeight)
      ) {
        pushRow(start, i, heightWithout, true)
        start = i
        sum = aspect
        // The photo that started this row may already fill it on its own (e.g. a panorama).
        const alone = width / aspect
        if (alone <= targetHeight) {
          pushRow(i, i + 1, alone, true)
          start = i + 1
          sum = 0
        }
        continue
      }
    }
    pushRow(start, i + 1, heightWith, true)
    start = i + 1
    sum = 0
  }

  if (start < clamped.length) {
    const natural = (width - gap * (clamped.length - start - 1)) / sum
    pushRow(
      start,
      clamped.length,
      Math.min(targetHeight, natural),
      natural <= targetHeight
    )
  }
  return rows
}

/** Left offset of each item in a row. */
export function rowOffsets(row: JustifiedRow, gap: number): number[] {
  const offsets: number[] = []
  let x = 0
  for (const w of row.widths) {
    offsets.push(x)
    x += w + gap
  }
  return offsets
}
