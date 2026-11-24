import { basename, joinKey, parentKey, uniqueName } from "@/lib/paths"

export type ClipboardOp = "copy" | "cut"

export interface PasteStep {
  from: string
  to: string
}

export interface PastePlan {
  steps: PasteStep[]
  /** Items that cannot go there (a folder into itself or its own subfolder). */
  invalid: string[]
  /** Cut items already in the target folder (nothing to do). */
  unchanged: string[]
}

/** True when `target` is `folder` itself or somewhere inside it. */
export function isSameOrInside(target: string, folder: string): boolean {
  return target === folder || target.startsWith(`${folder}/`)
}

/**
 * What pasting `keys` into `folder` does. Copies get `name (2)` style names when the name is taken
 * (including by earlier steps); moves keep their names and let the server report conflicts.
 */
export function planPaste({
  keys,
  folder,
  op,
  existingNames,
  directories,
}: {
  keys: readonly string[]
  folder: string
  op: ClipboardOp
  /** Names already present in `folder`. */
  existingNames: ReadonlySet<string>
  /** Which of `keys` are folders. */
  directories: ReadonlySet<string>
}): PastePlan {
  const taken = new Set(existingNames)
  const plan: PastePlan = { steps: [], invalid: [], unchanged: [] }
  for (const key of keys) {
    if (directories.has(key) && isSameOrInside(folder, key)) {
      plan.invalid.push(key)
      continue
    }
    const name = basename(key)
    if (op === "cut") {
      if (parentKey(key) === folder) {
        plan.unchanged.push(key)
        continue
      }
      plan.steps.push({ from: key, to: joinKey(folder, name) })
      taken.add(name)
      continue
    }
    const target = uniqueName(name, taken)
    taken.add(target)
    plan.steps.push({ from: key, to: joinKey(folder, target) })
  }
  return plan
}
