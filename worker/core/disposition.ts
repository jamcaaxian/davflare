/**
 * Content-Disposition with an ASCII fallback (`filename="…"`; Headers only accept ByteStrings, so
 * non-printable ASCII and `"` `\` become `_`) plus the RFC 5987/6266 UTF-8 name (`filename*`).
 * Ported from legacy/functions/api/_disposition.ts.
 */
export function contentDisposition(
  filename: string,
  type: "attachment" | "inline" = "attachment",
  defaultName = "download"
): string {
  const name = filename || defaultName
  const fallback =
    name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_") || defaultName
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  )
  return `${type}; filename="${fallback}"; filename*=UTF-8''${encoded}`
}
