/**
 * The one path-normalisation rule for object keys.
 *
 * Keys are raw R2 keys: no URL decoding happens here. Query parameters are already decoded
 * once by URLSearchParams and JSON bodies carry raw keys; decoding again would turn a literal
 * `%2e` in a file name into `.` and point at a different object (legacy
 * apiPathDecodeOnce.test.ts). WebDAV URLs are decoded per segment before reaching these
 * helpers (worker/core/paths.ts).
 */
import { INTERNAL_PREFIX, INTERNAL_ROOT } from "./constants"

export type PathProblem =
  /** Empty path where a key is required. */
  | "missing"
  /** Contains a `..` segment. */
  | "invalid"
  /** Points into the internal `_$flaredrive$` tree. */
  | "internal"
  /** A file key was requested but the input ends with `/`. */
  | "directory"

export type PathResult<T = string> =
  { ok: true; key: T } | { ok: false; problem: PathProblem }

/** Trim, turn backslashes into slashes, drop leading slashes. Never URL-decodes. */
export function cleanPath(raw: string | null | undefined): string {
  return (raw ?? "").trim().replace(/\\/g, "/").replace(/^\/+/, "")
}

/** Split into segments, dropping empty and `.` segments. `null` when a `..` segment exists. */
export function splitSegments(path: string): string[] | null {
  const parts = path.split("/").filter((part) => part !== "" && part !== ".")
  return parts.includes("..") ? null : parts
}

/**
 * True for the internal tree: the bare root, anything below it, and nested bare roots that
 * survive normalisation (`wrap/_$flaredrive$`, `a/_$flaredrive$/b`). A user folder named
 * `_$flaredrive$backup` is not internal.
 */
export function isInternalKey(key: string): boolean {
  return (
    key === INTERNAL_ROOT ||
    key.startsWith(INTERNAL_PREFIX) ||
    key.includes(`/${INTERNAL_ROOT}/`) ||
    key.endsWith(`/${INTERNAL_ROOT}`)
  )
}

/** A key for a file or a directory; a trailing slash is allowed and stripped. */
export function normalizeKey(raw: string | null | undefined): PathResult {
  const cleaned = cleanPath(raw)
  if (!cleaned) return { ok: false, problem: "missing" }
  const parts = splitSegments(cleaned)
  if (parts === null) return { ok: false, problem: "invalid" }
  if (parts.length === 0) return { ok: false, problem: "missing" }
  const key = parts.join("/")
  if (isInternalKey(key)) return { ok: false, problem: "internal" }
  return { ok: true, key }
}

/** A key that must name a file: like `normalizeKey`, but a trailing slash is an error. */
export function normalizeFileKey(raw: string | null | undefined): PathResult {
  const result = normalizeKey(raw)
  if (!result.ok) return result
  if (cleanPath(raw).endsWith("/")) return { ok: false, problem: "directory" }
  return result
}

/**
 * A folder as a listing prefix: `""` for the root, otherwise `"a/b/"` (always with a
 * trailing slash). An empty input is the root, not an error.
 */
export function normalizeFolderPrefix(
  raw: string | null | undefined
): PathResult {
  const cleaned = cleanPath(raw)
  if (!cleaned) return { ok: true, key: "" }
  const parts = splitSegments(cleaned)
  if (parts === null) return { ok: false, problem: "invalid" }
  if (parts.length === 0) return { ok: true, key: "" }
  const joined = parts.join("/")
  if (isInternalKey(joined)) return { ok: false, problem: "internal" }
  return { ok: true, key: `${joined}/` }
}

/** `a/b/c.txt` → `a/b`; `c.txt` → `""`. Trailing slashes are ignored. */
export function parentKey(key: string): string {
  const trimmed = key.replace(/\/+$/, "")
  const slash = trimmed.lastIndexOf("/")
  return slash < 0 ? "" : trimmed.slice(0, slash)
}

/** `a/b/c.txt` → `c.txt`. Trailing slashes are ignored. */
export function basename(key: string): string {
  const trimmed = key.replace(/\/+$/, "")
  return trimmed.slice(trimmed.lastIndexOf("/") + 1)
}

/** Join a directory key (with or without trailing slash, `""` = root) and a child name. */
export function joinKey(dir: string, name: string): string {
  const base = dir.replace(/\/+$/, "")
  return base ? `${base}/${name}` : name
}

/** `photo.tar.gz` → `{ stem: "photo.tar", ext: ".gz" }`; dotfiles have no extension. */
export function splitNameExt(name: string): { stem: string; ext: string } {
  const dot = name.lastIndexOf(".")
  if (dot <= 0) return { stem: name, ext: "" }
  return { stem: name.slice(0, dot), ext: name.slice(dot) }
}

/** Lower-case extension without the dot (`"JPG"` → `"jpg"`), `""` when there is none. */
export function extension(name: string): string {
  return splitNameExt(name).ext.slice(1).toLowerCase()
}

/** Percent-encode each segment for use in a URL path (`/webdav/` + this). */
export function encodeKeyForUrl(key: string): string {
  return key
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/")
}

/** Ancestor directory keys from the top: `a/b/c.txt` → `["a", "a/b"]`. */
export function ancestorKeys(key: string): string[] {
  const parts = key.replace(/\/+$/, "").split("/").filter(Boolean)
  const result: string[] = []
  for (let i = 1; i < parts.length; i++)
    result.push(parts.slice(0, i).join("/"))
  return result
}

/**
 * True when `key` is `root` itself or inside it. An empty root contains everything.
 * Both arguments are normalised keys (no leading/trailing slash).
 */
export function isWithinRoot(
  key: string,
  root: string | null | undefined
): boolean {
  const base = (root ?? "").replace(/^\/+|\/+$/g, "")
  if (!base) return true
  const target = key.replace(/\/+$/, "")
  return target === base || target.startsWith(`${base}/`)
}

/** `name (2).ext` style de-duplication against a set of taken names. */
export function uniqueName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name
  const { stem, ext } = splitNameExt(name)
  let index = 2
  while (taken.has(`${stem} (${index})${ext}`)) index++
  return `${stem} (${index})${ext}`
}
