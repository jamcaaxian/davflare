export interface Segment {
  text: string
  match: boolean
}

/**
 * Splits `text` around case-insensitive occurrences of `query` (whitespace-separated terms each
 * match). Rendering the segments as text nodes keeps highlighting XSS-safe by construction.
 */
export function highlightSegments(text: string, query: string): Segment[] {
  const terms = query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((term) => term.toLocaleLowerCase())
  if (!text || terms.length === 0) return text ? [{ text, match: false }] : []

  const lower = text.toLocaleLowerCase()
  // Mark every matched character, then merge runs; overlapping terms just extend a run.
  const marked = new Array<boolean>(text.length).fill(false)
  for (const term of terms) {
    let from = 0
    for (;;) {
      const at = lower.indexOf(term, from)
      if (at < 0) break
      for (let i = at; i < at + term.length; i++) marked[i] = true
      from = at + Math.max(1, term.length)
    }
  }

  const segments: Segment[] = []
  for (let i = 0; i < text.length; i++) {
    const last = segments[segments.length - 1]
    if (last && last.match === marked[i]) last.text += text[i]
    else segments.push({ text: text[i], match: marked[i] })
  }
  return segments
}
