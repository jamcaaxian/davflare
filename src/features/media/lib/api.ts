import type {
  PhotoMetaRequest,
  PhotoMetaResponse,
  PhotosResponse,
} from "@shared/api/photos"
import {
  THUMB_HEIGHT_HEADER,
  THUMB_SOURCE_HEADER,
  THUMB_WIDTH_HEADER,
  unquoteEtag,
  type ThumbGenerateResponse,
  type ThumbSize,
} from "@shared/api/thumbs"
import { encodeKeyForUrl } from "@shared/paths"

import { apiFetch, apiJson, isApiError } from "@/lib/api"

function thumbPath(etag: string, size: ThumbSize) {
  return `/api/thumbs/${encodeURIComponent(unquoteEtag(etag))}/${size}`
}

export const mediaApi = {
  photos(params: {
    prefix?: string
    cursor?: string
    limit?: number
    signal?: AbortSignal
  }) {
    const { signal, ...query } = params
    return apiJson<PhotosResponse>("/api/photos", { query, signal })
  },

  async thumbExists(
    etag: string,
    size: ThumbSize,
    signal?: AbortSignal
  ): Promise<boolean> {
    try {
      await apiFetch(thumbPath(etag, size), { method: "HEAD", signal })
      return true
    } catch (error) {
      if (isApiError(error) && error.status === 404) return false
      throw error
    }
  },

  async putThumb(
    etag: string,
    size: ThumbSize,
    blob: Blob,
    meta: { width: number; height: number; source: string },
    signal?: AbortSignal
  ): Promise<void> {
    await apiFetch(thumbPath(etag, size), {
      method: "PUT",
      body: blob,
      signal,
      headers: {
        "Content-Type": blob.type || "image/webp",
        [THUMB_WIDTH_HEADER]: String(meta.width),
        [THUMB_HEIGHT_HEADER]: String(meta.height),
        [THUMB_SOURCE_HEADER]: encodeURIComponent(meta.source),
      },
    })
  },

  /** Both sizes built on the server (Cloudflare Images); errors mean "build them here instead". */
  generateThumbs(key: string, etag: string, signal?: AbortSignal) {
    return apiJson<ThumbGenerateResponse>("/api/thumbs/generate", {
      method: "POST",
      json: { key, etag: unquoteEtag(etag) },
      signal,
    })
  },

  postMeta(body: PhotoMetaRequest) {
    return apiJson<PhotoMetaResponse>("/api/photos/meta", {
      method: "POST",
      json: body,
    })
  },

  /** The original bytes (authenticated in every mode). */
  original(key: string, signal?: AbortSignal) {
    return apiFetch(`/webdav/${encodeKeyForUrl(key)}`, {
      signal,
      headers: { Accept: "*/*" },
    })
  },
}
