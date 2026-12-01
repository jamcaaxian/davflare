/**
 * In-app copy / cut / paste through the system clipboard. Copy and cut write our keys under a
 * private MIME type (plus the paths as text); paste reads them back, or falls back to the in-app
 * copy for browsers that drop custom types. Pasted files (screenshots, Finder copies) upload.
 */
import type { ListItem } from "@shared/api"

import { pastedFileName } from "./names"
import type { ClipboardOp } from "./paste-plan"

export const CLIPBOARD_MIME = "application/x-davflare-clipboard"

export interface ClipboardPayload {
  op: ClipboardOp
  keys: string[]
  directories: string[]
  /** Page origin that wrote it: keys from another drive must never be pasted here. */
  origin: string
}

/** What the in-app clipboard store holds. */
export interface InAppClipboard {
  op: ClipboardOp | null
  keys: readonly string[]
  directories: readonly string[]
}

export function clipboardPayload(
  op: ClipboardOp,
  items: readonly ListItem[],
  origin: string
): ClipboardPayload {
  return {
    op,
    keys: items.map((item) => item.key),
    directories: items.filter((item) => item.isDir).map((item) => item.key),
    origin,
  }
}

/** The plain-text flavour: one `/path` per line (what other apps get when they paste). */
export function clipboardText(keys: readonly string[]): string {
  return keys.map((key) => `/${key}`).join("\n")
}

function parsePayload(raw: string): ClipboardPayload | null {
  try {
    const value = JSON.parse(raw) as Partial<ClipboardPayload>
    if (value.op !== "copy" && value.op !== "cut") return null
    if (
      !Array.isArray(value.keys) ||
      !value.keys.every((key) => typeof key === "string")
    )
      return null
    const directories = Array.isArray(value.directories)
      ? value.directories.filter(
          (key): key is string => typeof key === "string"
        )
      : []
    return {
      op: value.op,
      keys: value.keys,
      directories,
      origin: String(value.origin ?? ""),
    }
  } catch {
    return null
  }
}

/**
 * The keys a paste should act on, or null when the clipboard holds none of ours. Our MIME type
 * wins (same origin only); otherwise the in-app copy is trusted only when the text on the system
 * clipboard is still what we put there (or empty), so pasting text copied elsewhere does nothing.
 */
export function resolvePaste(
  data: Pick<DataTransfer, "getData">,
  inApp: InAppClipboard,
  origin: string
): ClipboardPayload | null {
  const ours = parsePayload(data.getData(CLIPBOARD_MIME))
  if (ours) return ours.origin === origin && ours.keys.length ? ours : null
  if (!inApp.op || inApp.keys.length === 0) return null
  const text = data.getData("text/plain")
  if (text && text !== clipboardText(inApp.keys)) return null
  return {
    op: inApp.op,
    keys: [...inApp.keys],
    directories: [...inApp.directories],
    origin,
  }
}

/** Screenshots arrive as `image.png`; give them a dated name instead. */
export function namePastedFiles(
  files: readonly File[],
  baseName: string,
  now = new Date()
): File[] {
  return files.map((file) =>
    !file.name || /^image\.\w+$/i.test(file.name)
      ? new File([file], pastedFileName(baseName, file.type, now), {
          type: file.type,
          lastModified: file.lastModified,
        })
      : file
  )
}
