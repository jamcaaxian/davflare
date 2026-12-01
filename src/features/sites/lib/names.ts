/** UTF-16 length cap that keeps the extension and never splits a surrogate pair (same as the server). */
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
