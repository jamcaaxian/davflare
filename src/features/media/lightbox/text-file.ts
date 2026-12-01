import { encodeKeyForUrl } from "@shared/paths"

import { apiFetch, isApiError } from "@/lib/api"

/**
 * Text files in the lightbox: read over WebDAV (fresh, never from the HTTP cache) and saved back
 * with `PUT /webdav/…` + `If-Match`, so a save never silently overwrites a newer version.
 */

/** Larger files are not loaded into the editor (download them instead). */
export const TEXT_PREVIEW_MAX_BYTES = 5 * 1024 * 1024

export interface LoadedText {
  text: string
  /** Quoted ETag of the version that was read. */
  etag: string | null
}

/** The file changed on the server since it was opened (HTTP 412). */
export class SaveConflictError extends Error {
  constructor() {
    super("The file changed since it was opened")
    this.name = "SaveConflictError"
  }
}

function url(key: string) {
  return `/webdav/${encodeKeyForUrl(key)}`
}

/** Reads the file; one quiet retry for a server hiccup (a read right after an aborted one can fail). */
export async function loadText(
  key: string,
  signal?: AbortSignal
): Promise<LoadedText> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await apiFetch(url(key), {
        signal,
        cache: "no-store",
        headers: { Accept: "*/*" },
      })
      const buffer = await response.arrayBuffer()
      return {
        text: decodeText(new Uint8Array(buffer)),
        etag: response.headers.get("ETag"),
      }
    } catch (error) {
      const transient =
        isApiError(error) && (error.status >= 500 || error.isNetwork)
      if (attempt > 0 || !transient || signal?.aborted) throw error
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
  }
}

/** UTF-8 (BOM stripped), falling back to UTF-16 when a BOM says so. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe)
    return new TextDecoder("utf-16le").decode(bytes.subarray(2))
  if (bytes[0] === 0xfe && bytes[1] === 0xff)
    return new TextDecoder("utf-16be").decode(bytes.subarray(2))
  return new TextDecoder("utf-8").decode(bytes)
}

/**
 * Saves `text`. With `etag` the write only happens if the file is still that version; `null`
 * overwrites unconditionally (after the user chose to). Returns the new ETag.
 */
export async function saveText(
  key: string,
  text: string,
  etag: string | null,
  contentType?: string
): Promise<string | null> {
  const headers: Record<string, string> = {
    "Content-Type":
      contentType && /^text\/|json|xml|javascript/.test(contentType)
        ? contentType
        : "text/plain; charset=utf-8",
  }
  if (etag) headers["If-Match"] = etag
  try {
    const response = await apiFetch(url(key), {
      method: "PUT",
      body: new Blob([text]),
      headers,
    })
    return response.headers.get("ETag")
  } catch (error) {
    if (isApiError(error) && error.status === 412) throw new SaveConflictError()
    throw error
  }
}

/** Line count shown in the footer ("1 line" for an empty file, like editors). */
export function lineCount(text: string): number {
  let count = 1
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) count++
  return count
}
