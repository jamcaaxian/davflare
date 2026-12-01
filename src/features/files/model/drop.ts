/**
 * Files dropped from the operating system, including whole folders (via `webkitGetAsEntry`).
 * `snapshotDrop` must run synchronously inside the `drop` handler: DataTransfer items are only
 * readable during the event. The returned function walks the folders afterwards.
 */

export interface CollectedFiles {
  files: File[]
  /** Path of each file relative to the drop target (`Trip/day 1/a.jpg`). */
  relativePaths: string[]
  /** Every folder that was dropped (relative paths), so empty ones can be created too. */
  directories: string[]
}

/** Operating-system clutter that never belongs in a drive. */
const IGNORED_NAMES = new Set([
  ".DS_Store",
  "Thumbs.db",
  "desktop.ini",
  ".localized",
])

export function isIgnoredName(name: string): boolean {
  return IGNORED_NAMES.has(name) || name.startsWith("._")
}

/** Minimal shape of the File and Directory Entries API we use (also what tests fake). */
export interface DropEntry {
  name: string
  isFile: boolean
  isDirectory: boolean
  file?: (
    success: (file: File) => void,
    failure?: (error: unknown) => void
  ) => void
  createReader?: () => {
    readEntries: (
      success: (entries: DropEntry[]) => void,
      failure?: (error: unknown) => void
    ) => void
  }
}

/** True when a drag carries files from outside the page (not our own items). */
export function isExternalFileDrag(dataTransfer: DataTransfer | null): boolean {
  if (!dataTransfer) return false
  return Array.from(dataTransfer.types).includes("Files")
}

export function snapshotDrop(
  dataTransfer: DataTransfer
): () => Promise<CollectedFiles> {
  const entries: DropEntry[] = []
  const loose: File[] = []
  for (const item of Array.from(dataTransfer.items ?? [])) {
    if (item.kind !== "file") continue
    const entry = (item.webkitGetAsEntry?.() ?? null) as DropEntry | null
    if (entry) {
      entries.push(entry)
    } else {
      const file = item.getAsFile()
      if (file) loose.push(file)
    }
  }
  if (entries.length === 0 && loose.length === 0)
    loose.push(...Array.from(dataTransfer.files ?? []))
  return () => collectEntries(entries, loose)
}

function readFile(entry: DropEntry): Promise<File> {
  return new Promise((resolve, reject) => {
    if (!entry.file) reject(new Error("not a file entry"))
    else entry.file(resolve, reject)
  })
}

async function readDirectory(entry: DropEntry): Promise<DropEntry[]> {
  const reader = entry.createReader?.()
  if (!reader) return []
  const all: DropEntry[] = []
  // readEntries returns batches (≈100 in Chrome) until an empty one.
  for (;;) {
    const batch = await new Promise<DropEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject)
    )
    if (batch.length === 0) return all
    all.push(...batch)
  }
}

export async function collectEntries(
  entries: readonly DropEntry[],
  loose: readonly File[] = []
): Promise<CollectedFiles> {
  const result: CollectedFiles = {
    files: [],
    relativePaths: [],
    directories: [],
  }
  for (const file of loose) {
    if (isIgnoredName(file.name)) continue
    result.files.push(file)
    result.relativePaths.push(file.name)
  }

  const walk = async (entry: DropEntry, prefix: string): Promise<void> => {
    if (isIgnoredName(entry.name)) return
    if (entry.isFile) {
      try {
        const file = await readFile(entry)
        result.files.push(file)
        result.relativePaths.push(`${prefix}${entry.name}`)
      } catch {
        // Unreadable entries (permissions, broken links) are skipped, not fatal.
      }
      return
    }
    if (entry.isDirectory) {
      const path = `${prefix}${entry.name}`
      result.directories.push(path)
      for (const child of await readDirectory(entry))
        await walk(child, `${path}/`)
    }
  }

  for (const entry of entries) await walk(entry, "")
  return result
}

/** Folders that received no files (they still need to be created). */
export function emptyDirectories(collected: CollectedFiles): string[] {
  const filled = new Set<string>()
  for (const path of collected.relativePaths) {
    const parts = path.split("/")
    for (let i = 1; i < parts.length; i++)
      filled.add(parts.slice(0, i).join("/"))
  }
  return collected.directories.filter((directory) => !filled.has(directory))
}
