import type { MessageKey } from "@/lib/i18n"
import { splitNameExt } from "@/lib/paths"

/** R2 keys are ≤ 1024 bytes; a single segment this long is already unusable. */
const MAX_NAME_BYTES = 255

/** Why `raw` is not a usable name in a folder holding `taken`, or null when it is fine. */
export function validateName(
  raw: string,
  { taken, current }: { taken: ReadonlySet<string>; current?: string }
): MessageKey | null {
  const name = raw.trim()
  if (!name) return "files.nameEmpty"
  if (name.includes("/")) return "files.nameSlash"
  if (name === "." || name === "..") return "files.nameDots"
  if (new TextEncoder().encode(name).length > MAX_NAME_BYTES)
    return "files.nameTooLong"
  if (name !== current && taken.has(name)) return "files.nameTaken"
  return null
}

/** The extension a rename would change (`{ from: ".jpg", to: ".png" }`), or null. */
export function extensionChange(
  from: string,
  to: string
): { from: string; to: string } | null {
  const before = splitNameExt(from).ext.toLowerCase()
  const after = splitNameExt(to.trim()).ext.toLowerCase()
  if (!before || before === after) return null
  return { from: before, to: after || "—" }
}

/** Selection range covering the name without its extension (what you usually want to retype). */
export function stemSelection(name: string, isDir: boolean): [number, number] {
  if (isDir) return [0, name.length]
  return [0, splitNameExt(name).stem.length]
}

/** "Pasted image 2026-11-07 at 14.03.22.png" */
export function pastedFileName(
  base: string,
  type: string,
  now = new Date()
): string {
  const pad = (value: number) => String(value).padStart(2, "0")
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}.${pad(now.getMinutes())}.${pad(now.getSeconds())}`
  const ext = type.split("/")[1]?.split("+")[0]?.replace("jpeg", "jpg") || "png"
  return `${base} ${stamp}.${ext}`
}
