import { SHARE_TEXT_PREVIEW_MAX_BYTES } from "@shared/api"
import { encodeKeyForUrl } from "@shared/paths"

import { apiFetch, isApiError } from "@/lib/api"

export const PASTE_MAX_BYTES = SHARE_TEXT_PREVIEW_MAX_BYTES

const encoder = new TextEncoder()
export const utf8Length = (text: string): number => encoder.encode(text).length

/** `text 2026-11-24 15.30.22.txt` — local time, no characters that clash with paths. */
export function defaultPasteName(now = new Date(), label = "text"): string {
  const pad = (value: number) => String(value).padStart(2, "0")
  return `${label} ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}.${pad(now.getMinutes())}.${pad(now.getSeconds())}.txt`
}

export type NameProblem = "empty" | "slash" | "dots" | "long"

/** Why `raw` can't be a file name, or null. A missing `.txt` is added by `withTxt`. */
export function checkPasteName(raw: string): NameProblem | null {
  const name = raw.trim()
  if (!name) return "empty"
  if (name.includes("/")) return "slash"
  if (name === "." || name === "..") return "dots"
  if (utf8Length(name) > 255) return "long"
  return null
}

export function withTxt(name: string): string {
  const trimmed = name.trim()
  return /\.txt$/i.test(trimmed) ? trimmed : `${trimmed}.txt`
}

/** `a.txt` → `a (2).txt` → `a (3).txt` … */
export function numberedName(name: string, attempt: number): string {
  if (attempt <= 1) return name
  const dot = name.lastIndexOf(".")
  return dot > 0
    ? `${name.slice(0, dot)} (${attempt})${name.slice(dot)}`
    : `${name} (${attempt})`
}

const MAX_ATTEMPTS = 20

/**
 * Writes `text` as a new file in `folder`. `If-None-Match: *` makes the server refuse to overwrite
 * (412), in which case the next free numbered name is tried. Returns the key that was created.
 */
export async function createPasteFile(
  folder: string,
  name: string,
  text: string
): Promise<string> {
  const body = new Blob([text], { type: "text/plain;charset=utf-8" })
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const key = folder
      ? `${folder}/${numberedName(name, attempt)}`
      : numberedName(name, attempt)
    try {
      await apiFetch(`/webdav/${encodeKeyForUrl(key)}`, {
        method: "PUT",
        headers: {
          "If-None-Match": "*",
          "Content-Type": "text/plain; charset=utf-8",
        },
        body,
      })
      return key
    } catch (error) {
      if (isApiError(error) && error.status === 412) continue
      throw error
    }
  }
  throw new Error("name taken")
}
