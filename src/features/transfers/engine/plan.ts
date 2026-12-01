/**
 * Turning picked/dropped files into upload targets, and settling name conflicts with what already
 * exists in the destination folder. Pure functions; the engine supplies the existing names.
 */
import {
  isInternalKey,
  joinKey,
  splitSegments,
  uniqueName,
} from "@shared/paths"

export type EntryKind = "file" | "folder"

export interface PlannedUpload {
  file: File
  /** Path below the destination folder, normalised (`Trip/day 1/a.jpg`). */
  relativePath: string
  /** Target object key. */
  key: string
  /** Send `overwrite=1` (replace an existing file). */
  overwrite: boolean
}

export interface UploadPlan {
  planned: PlannedUpload[]
  /** Files whose path was unusable (`..`, the internal tree). */
  rejected: File[]
}

/** First path segment: the file name, or the folder name for folder uploads. */
export function topName(relativePath: string): string {
  const slash = relativePath.indexOf("/")
  return slash < 0 ? relativePath : relativePath.slice(0, slash)
}

export function isNested(relativePath: string): boolean {
  return relativePath.includes("/")
}

function cleanRelativePath(raw: string): string | null {
  const segments = splitSegments(raw.replace(/\\/g, "/"))
  if (!segments || segments.length === 0) return null
  return segments.join("/")
}

/**
 * `relativePaths[i]` (or `file.webkitRelativePath`, or the name) below `folder`. Within one batch a
 * second file mapping to the same key is renamed (`a (2).jpg`), never silently dropped.
 */
export function planUploads(
  folder: string,
  files: readonly File[],
  relativePaths?: readonly (string | undefined)[]
): UploadPlan {
  const planned: PlannedUpload[] = []
  const rejected: File[] = []
  const takenByDir = new Map<string, Set<string>>()

  files.forEach((file, index) => {
    const raw = relativePaths?.[index] || file.webkitRelativePath || file.name
    let relativePath = cleanRelativePath(raw)
    if (!relativePath) {
      rejected.push(file)
      return
    }
    const slash = relativePath.lastIndexOf("/")
    const dir = slash < 0 ? "" : relativePath.slice(0, slash)
    const name = relativePath.slice(slash + 1)
    const taken = takenByDir.get(dir) ?? new Set<string>()
    takenByDir.set(dir, taken)
    const unique = uniqueName(name, taken)
    taken.add(unique)
    if (unique !== name) relativePath = dir ? `${dir}/${unique}` : unique

    const key = joinKey(folder, relativePath)
    if (isInternalKey(key)) {
      rejected.push(file)
      return
    }
    planned.push({ file, relativePath, key, overwrite: false })
  })

  return { planned, rejected }
}

export type ConflictChoice = "replace" | "keepBoth" | "skip"

export interface UploadConflict {
  /** Name in the destination folder. */
  name: string
  /** What the upload brings. */
  incoming: EntryKind
  /** What is already there. */
  existing: EntryKind
  /** Files the decision applies to. */
  files: number
}

export interface ConflictDecision {
  choice: ConflictChoice
  /** Use the same choice for every remaining conflict of this batch. */
  applyToAll: boolean
}

/**
 * Asks the user; `null` cancels the whole upload. `remaining` counts conflicts after this one;
 * `folder` is the destination ("" = root).
 */
export type ConflictResolver = (
  conflict: UploadConflict,
  remaining: number,
  folder: string
) => Promise<ConflictDecision | null>

/** Top-level names of the batch that already exist in the destination. */
export function detectConflicts(
  planned: readonly PlannedUpload[],
  existing: ReadonlyMap<string, EntryKind>
): UploadConflict[] {
  const groups = new Map<string, UploadConflict>()
  for (const upload of planned) {
    const name = topName(upload.relativePath)
    const kind = existing.get(name)
    if (!kind) continue
    const conflict = groups.get(name)
    if (conflict) conflict.files++
    else
      groups.set(name, {
        name,
        incoming: isNested(upload.relativePath) ? "folder" : "file",
        existing: kind,
        files: 1,
      })
  }
  return [...groups.values()]
}

/**
 * Apply per-name decisions:
 * - `skip` drops every file under that name;
 * - `replace` overwrites a same-kind entry (a folder is merged, same-named files inside replaced);
 *   replacing across kinds is impossible, so it falls back to `keepBoth`;
 * - `keepBoth` renames the incoming top-level entry (`IMG_1.jpg` → `IMG_1 (2).jpg`, `Trip` → `Trip (2)`).
 */
export function applyConflictDecisions(
  folder: string,
  planned: readonly PlannedUpload[],
  conflicts: readonly UploadConflict[],
  decisions: ReadonlyMap<string, ConflictChoice>,
  existing: ReadonlyMap<string, EntryKind>
): PlannedUpload[] {
  const byName = new Map(conflicts.map((conflict) => [conflict.name, conflict]))
  const taken = new Set<string>(existing.keys())
  for (const upload of planned) taken.add(topName(upload.relativePath))
  const renamed = new Map<string, string>()

  const result: PlannedUpload[] = []
  for (const upload of planned) {
    const name = topName(upload.relativePath)
    const conflict = byName.get(name)
    if (!conflict) {
      result.push(upload)
      continue
    }
    let choice = decisions.get(name) ?? "keepBoth"
    if (choice === "replace" && conflict.incoming !== conflict.existing)
      choice = "keepBoth"
    if (choice === "skip") continue
    if (choice === "replace") {
      result.push({ ...upload, overwrite: true })
      continue
    }
    let target = renamed.get(name)
    if (!target) {
      target = uniqueName(name, taken)
      taken.add(target)
      renamed.set(name, target)
    }
    const relativePath = target + upload.relativePath.slice(name.length)
    result.push({
      ...upload,
      relativePath,
      key: joinKey(folder, relativePath),
      overwrite: false,
    })
  }
  return result
}
