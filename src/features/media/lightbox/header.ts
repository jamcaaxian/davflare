import { queryOptions } from "@tanstack/react-query"
import type { ListItem } from "@shared/api"
import { encodeKeyForUrl } from "@shared/paths"

import { apiFetch } from "@/lib/api"

import { readExif, type RawExif } from "../lib/exif"
import {
  IMAGE_HEADER_BYTES,
  imageSize,
  type PixelSize,
} from "../lib/image-size"

/** EXIF and pixel size from the first 256 KB of the file (one Range request). */
export async function readHeader(
  key: string,
  signal?: AbortSignal
): Promise<{ exif: RawExif | null; size: PixelSize | null }> {
  const response = await apiFetch(`/webdav/${encodeKeyForUrl(key)}`, {
    signal,
    headers: { Accept: "*/*", Range: `bytes=0-${IMAGE_HEADER_BYTES - 1}` },
  })
  // A server that ignores Range streams the whole file: stop after the header.
  const reader = response.body?.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  while (reader && length < IMAGE_HEADER_BYTES) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    length += value.length
  }
  void reader?.cancel().catch(() => undefined)
  const bytes = new Uint8Array(Math.min(length, IMAGE_HEADER_BYTES))
  let offset = 0
  for (const chunk of chunks) {
    const part = chunk.subarray(0, Math.max(0, bytes.length - offset))
    bytes.set(part, offset)
    offset += part.length
  }
  const exif = await readExif(bytes)
  return { exif, size: imageSize(bytes) }
}

/** The header of a photo, read once per version (shared by the info panel and the title). */
export function headerQueryOptions(item: ListItem) {
  return queryOptions({
    queryKey: ["exif", item.key, item.etag] as const,
    queryFn: ({ signal }) => readHeader(item.key, signal),
    staleTime: Infinity,
    gcTime: 10 * 60_000,
    retry: false,
  })
}
