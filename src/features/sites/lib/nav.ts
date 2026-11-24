import type { NavGroupPayload } from "@shared/api"
import { SITE_NAV_MAX_LINKS } from "@shared/sites/rules"

export interface ParsedNav {
  groups: NavGroupPayload[]
  /** Links accepted. */
  count: number
  /** Lines that were not understood (1-based line numbers). */
  badLines: number[]
  /** More links than the server accepts. */
  tooMany: boolean
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === "http:" || url.protocol === "https:"
  } catch {
    return false
  }
}

/**
 * The nav editor's plain-text format:
 *
 *   # Group name
 *   Title | https://example.com
 *   https://example.com            (the address doubles as the title)
 *
 * Links before the first `#` line go to an unnamed group. Blank lines are ignored.
 */
export function parseNavText(text: string): ParsedNav {
  const groups: NavGroupPayload[] = []
  const badLines: number[] = []
  let count = 0
  let current: NavGroupPayload | null = null
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim()
    if (!line) return
    if (line.startsWith("#")) {
      current = { name: line.replace(/^#+\s*/, "").trim(), links: [] }
      groups.push(current)
      return
    }
    const bar = line.lastIndexOf("|")
    const title = bar >= 0 ? line.slice(0, bar).trim() : ""
    const href = (bar >= 0 ? line.slice(bar + 1) : line).trim()
    if (!isHttpUrl(href)) {
      badLines.push(index + 1)
      return
    }
    if (!current) {
      current = { name: "", links: [] }
      groups.push(current)
    }
    current.links.push({ title: title || href, href })
    count += 1
  })
  return {
    groups: groups.filter((group) => group.links.length > 0),
    count,
    badLines,
    tooMany: count > SITE_NAV_MAX_LINKS,
  }
}
