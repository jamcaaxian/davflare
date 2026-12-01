/**
 * Writing into `sites/{slug}/`: the generated index (with a trash safety net for a user's own
 * index.html), manifest-driven cleanup, and name allocation shared by every publish kind.
 */
import { META } from "@shared/constants"
import { chunk } from "../../core/concurrency"
import { isDirectoryMarker } from "../../core/storage"
import type { Env } from "../../env"
import { softDelete } from "../trash"
import { isManifestName, isSafeManifestRel } from "./manifest"

const GENERATED = { [META.generated]: "1" }

export function isGeneratedSiteObject(
  object: Pick<R2Object, "customMetadata"> | null | undefined
): boolean {
  return object?.customMetadata?.[META.generated] === "1"
}

/**
 * `sites/{slug}/index.html` may be the user's own page (uploaded by hand, copied by a folder
 * publish…). Before a publish replaces or removes it, move it to the trash unless we generated it.
 */
async function trashUserIndex(
  env: Env,
  prefix: string
): Promise<"trashed" | "generated" | "none"> {
  const key = `${prefix}index.html`
  const head = await env.BUCKET.head(key)
  if (!head || isDirectoryMarker(head)) return "none"
  if (isGeneratedSiteObject(head)) return "generated"
  await softDelete(env, [key])
  return "trashed"
}

export async function putGeneratedIndex(
  env: Env,
  prefix: string,
  html: string
): Promise<void> {
  await trashUserIndex(env, prefix)
  await env.BUCKET.put(`${prefix}index.html`, html, {
    httpMetadata: { contentType: "text/html; charset=utf-8" },
    customMetadata: { ...GENERATED },
  })
}

/** Delete site files by key; the index goes through the trash safety net. */
export async function deleteSiteKeys(
  env: Env,
  prefix: string,
  keys: readonly string[]
): Promise<number> {
  const indexKey = `${prefix}index.html`
  const rest = keys.filter((key) => key !== indexKey && key.startsWith(prefix))
  if (
    rest.length !== keys.length &&
    (await trashUserIndex(env, prefix)) === "generated"
  )
    rest.push(indexKey)
  for (const batch of chunk(rest, 1000))
    if (batch.length) await env.BUCKET.delete(batch)
  return rest.length
}

/** Rels a previous publish owned that the new one no longer writes (manifest files excluded). */
export function staleRels(
  owned: Iterable<string>,
  keep: ReadonlySet<string>
): string[] {
  return [...owned].filter(
    (rel) => isSafeManifestRel(rel) && !keep.has(rel) && !isManifestName(rel)
  )
}

/* ---------------------------------------------------------------------------------------------- */
/* Names                                                                                          */

const RESERVED = new Set([
  "index.html",
  "feed.xml",
  ".davflare-manifest.json",
  ".davflare-album.json",
])

/** UTF-16 length cap that keeps the extension and never splits a surrogate pair. */
export function shortenName(name: string, max: number): string {
  if (name.length <= max) return name
  const dot = name.lastIndexOf(".")
  const ext = dot > 0 && name.length - dot <= 16 ? name.slice(dot) : ""
  const budget = Math.max(1, max - ext.length)
  let stem = ""
  for (const ch of Array.from(ext ? name.slice(0, dot) : name)) {
    if (stem.length + ch.length > budget) break
    stem += ch
  }
  return `${stem.trimEnd() || "file"}${ext}`
}

/** A safe single path segment: no control characters, slashes or internal markers. */
export function sanitizeSiteName(raw: string): string {
  let out = raw
    // eslint-disable-next-line no-control-regex -- control characters never belong in a name
    .replace(/[\u0000-\u001f\u007f\\/]/g, "_")
    .replace(/_\$flaredrive\$/g, "_flaredrive_")
    .trim()
  if (!out || out === "." || out === "..") out = "file"
  return shortenName(out, 200)
}

function candidate(name: string, attempt: number): string {
  if (attempt === 1) return name
  const dot = name.lastIndexOf(".")
  return dot > 0
    ? `${name.slice(0, dot)}-${attempt}${name.slice(dot)}`
    : `${name}-${attempt}`
}

/**
 * Allocate unique names (case-insensitive) inside one site folder: the original name when free,
 * otherwise `stem-2.ext`, `stem-3.ext`… Names in `blockedLower` (files the site already has that
 * this publish does not own) and reserved names are never taken. `null` when allocation fails.
 */
export function allocateSiteNames(
  names: readonly string[],
  blockedLower: ReadonlySet<string>
): string[] | null {
  const used = new Set([...blockedLower].map((name) => name.toLowerCase()))
  const out: string[] = []
  for (const raw of names) {
    const base = sanitizeSiteName(raw)
    let chosen: string | null = null
    for (let attempt = 1; attempt <= 10_000; attempt += 1) {
      const name = candidate(base, attempt)
      const lower = name.toLowerCase()
      if (RESERVED.has(lower) || !isSafeManifestRel(name) || used.has(lower))
        continue
      chosen = name
      break
    }
    if (!chosen) return null
    used.add(chosen.toLowerCase())
    out.push(chosen)
  }
  return out
}

/** Names directly inside `prefix` (files and sub-folders), for collision checks. */
export async function listTopLevelNames(
  bucket: R2Bucket,
  prefix: string
): Promise<string[]> {
  const names: string[] = []
  let cursor: string | undefined
  for (let page = 0; page < 20; page += 1) {
    const listing = await bucket.list({ prefix, delimiter: "/", cursor })
    for (const object of listing.objects)
      names.push(object.key.slice(prefix.length))
    for (const sub of listing.delimitedPrefixes)
      names.push(sub.slice(prefix.length).replace(/\/$/, ""))
    if (!listing.truncated) break
    cursor = listing.cursor
  }
  return names
}

/** Blocked (lower-case) names in `dir` of a site: existing entries the publish does not own. */
export async function blockedNames(
  bucket: R2Bucket,
  prefix: string,
  owned: ReadonlySet<string>,
  dir = ""
): Promise<Set<string>> {
  const blocked = new Set<string>()
  const relDir = dir ? `${dir}/` : ""
  for (const name of await listTopLevelNames(bucket, `${prefix}${relDir}`)) {
    if (!owned.has(`${relDir}${name}`)) blocked.add(name.toLowerCase())
  }
  return blocked
}
