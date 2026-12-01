import {
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query"
import type {
  DeleteImageResponse,
  HostedImage,
  ImagesListResponse,
} from "@shared/api"

import { apiJson, apiUrl, getApiConfig } from "@/lib/api"

export const imagesQueryKey = ["images"] as const

export const imagesApi = {
  list: (signal?: AbortSignal) =>
    apiJson<ImagesListResponse>("/api/images", { signal }),
  remove: (id: string) =>
    apiJson<DeleteImageResponse>("/api/images", {
      method: "DELETE",
      query: { id },
    }),
}

export function imagesQueryOptions() {
  return queryOptions({
    queryKey: imagesQueryKey,
    queryFn: ({ signal }) => imagesApi.list(signal),
    staleTime: 30_000,
  })
}

/** The owner's own preview bytes: works with the session cookie, with or without SITES_HOST. */
export function imageRawUrl(id: string): string {
  return apiUrl(`/api/images/${id}/raw`)
}

export class UploadError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = "UploadError"
    this.status = status
  }
}

/**
 * Uploads one image as a raw body (`X-File-Name` percent-encoded). XMLHttpRequest because `fetch`
 * can't report upload progress.
 */
export function uploadImage(
  file: File,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal
): Promise<HostedImage> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open("POST", apiUrl("/api/images"))
    xhr.setRequestHeader("Accept", "application/json")
    xhr.setRequestHeader("X-File-Name", encodeURIComponent(file.name))
    xhr.setRequestHeader(
      "Content-Type",
      file.type || "application/octet-stream"
    )
    for (const [name, value] of Object.entries(getApiConfig().headers()))
      xhr.setRequestHeader(name, value)
    xhr.withCredentials = getApiConfig().mode === "web"
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total)
    }
    xhr.onerror = () => reject(new UploadError(0, "network"))
    xhr.onabort = () => reject(new DOMException("Aborted", "AbortError"))
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as HostedImage)
        } catch {
          reject(new UploadError(xhr.status, "bad response"))
        }
        return
      }
      let message = xhr.responseText
      try {
        const parsed = JSON.parse(xhr.responseText) as {
          error?: { message?: string } | string
        }
        message =
          typeof parsed.error === "string"
            ? parsed.error
            : (parsed.error?.message ?? message)
      } catch {
        // plain text body
      }
      reject(
        new UploadError(
          xhr.status,
          message.trim() || `Request failed (${xhr.status})`
        )
      )
    }
    signal?.addEventListener("abort", () => xhr.abort(), { once: true })
    xhr.send(file)
  })
}

export function useDeleteImage() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => imagesApi.remove(id),
    onSuccess: (_result, id) => {
      client.setQueryData<ImagesListResponse>(
        imagesQueryKey,
        (old) =>
          old && {
            ...old,
            images: old.images.filter((image) => image.id !== id),
          }
      )
    },
  })
}
